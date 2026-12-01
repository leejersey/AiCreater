"""Ownership and queue boundary checks against an owned disposable database."""
from contextlib import ExitStack
import os
import copy
import json
from pathlib import Path
import tempfile
import unittest
import uuid
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient
from psycopg.types.json import Jsonb

from services.projects.store import Store
from services.tests.test_projects import PROFILE


@unittest.skipUnless(os.environ.get('TEST_DATABASE_URL'),'Requires disposable PostgreSQL')
class VisualApiTests(unittest.TestCase):
    def setUp(self):
        from services.api.app import create_app
        stack=ExitStack();self.addCleanup(stack.close)
        self.store=Store(os.environ['TEST_DATABASE_URL'],stack.enter_context(tempfile.TemporaryDirectory()),PROFILE)
        self.client=stack.enter_context(TestClient(create_app(self.store),base_url='http://127.0.0.1:8000',client=('127.0.0.1',51000)))
        # Many tests register from the same address; a disposable database may reset the registration rate limit.
        with self.store.connection() as conn:conn.execute('DELETE FROM auth_limits')
        self.assertEqual(self.client.post('/api/auth/register',json={'username':'qa_'+uuid.uuid4().hex[:16],'password':'test-password-2026'}).status_code,201)
        project=self.client.post('/api/projects',json={'title':'Visual QA','source_text':'先读代码。再修改文件。'}).json()
        self.pid=project['id'];self.path='/api/projects/'+self.pid+'/visual'
        # Workers claim the oldest queued job of a lane: start each test with nothing queued or running.
        with self.store.connection() as conn:conn.execute("UPDATE jobs SET state='cancelled' WHERE state IN ('queued','running')")

    def test_prepare_is_local_strict_and_ownership_checked(self):
        self.assertEqual(self.client.get(self.path).json(),{'jobs':[]})
        for body in [{'expected_revision':True},{'expected_revision':1,'paid':True}]:
            self.assertEqual(self.client.post(self.path+'/prepare',json=body).status_code,422)
        # Creating the course already prepared its chapters; preparing again changes nothing.
        current=self.client.get('/api/projects/'+self.pid).json()
        self.assertTrue(current['scenes'])
        response=self.client.post(self.path+'/prepare',json={'expected_revision':current['revision']})
        self.assertEqual(response.status_code,200,response.text)
        self.assertTrue(response.json()['scenes'])
        self.assertEqual(self.client.get(self.path).json(),{'jobs':[]})
        with self.store.connection() as conn:
            self.assertEqual(conn.execute('SELECT count(*) AS n FROM jobs WHERE project_id=%s',[self.pid]).fetchone()['n'],0)
        self.client.post('/api/auth/logout',json={})
        self.assertEqual(self.client.get(self.path).status_code,401)
        self.client.post('/api/auth/register',json={'username':'other_'+uuid.uuid4().hex[:16],'password':'test-password-2026'})
        self.assertEqual(self.client.get(self.path).status_code,404)
        self.assertEqual(self.client.post(self.path+'/prepare',json={'expected_revision':1}).status_code,404)

    def test_a_deleted_chapter_can_be_restored_in_place_for_ten_minutes(self):
        project=self.client.get('/api/projects/'+self.pid).json()
        project=self.client.post(self.path+'/chapters/'+project['scenes'][0]['id']+'/split',json={'expected_revision':project['revision'],'at':5}).json()
        first,second=[s['id'] for s in project['scenes']]
        deleted=self.client.post(self.path+'/chapters/'+first+'/delete',json={'expected_revision':project['revision'],'confirmed':True}).json()
        self.assertEqual([s['id'] for s in deleted['scenes']],[second])
        url=self.path+'/chapters/'+first+'/restore'
        self.assertEqual(self.client.post(url,json={'expected_revision':project['revision'],'at':0}).status_code,409)  # stale revision
        restored=self.client.post(url,json={'expected_revision':deleted['revision'],'at':0})
        self.assertEqual(restored.status_code,200,restored.text)
        self.assertEqual([s['id'] for s in restored.json()['scenes']],[first,second])
        self.assertEqual(self.client.post(url,json={'expected_revision':restored.json()['revision'],'at':0}).status_code,409)  # not deleted any more
        again=self.client.post(self.path+'/chapters/'+first+'/delete',json={'expected_revision':restored.json()['revision'],'confirmed':True}).json()
        with self.store.connection() as conn:conn.execute("UPDATE scenes SET deleted_at=now()-interval '11 minutes' WHERE id=%s",[first])
        self.assertEqual(self.client.post(url,json={'expected_revision':again['revision'],'at':0}).status_code,409)

    def test_a_running_agent_shows_its_newest_frames(self):
        from services.visual import worker
        project,row,_=self.ready_scene()
        job=self.client.post(self.path+'/agent',json={'scene_id':row['id'],'expected_revision':project['revision'],'confirmed':True,'max_turns':25}).json()
        live=self.path+'/'+job['id']+'/live'
        self.assertEqual(self.client.get(live).json(),{'frames':[]})  # queued: nothing yet
        claim=self.client.app.state.visual.claim('workflow')
        root=self.store.public.resolve()/'visual'
        with patch.object(worker,'WORK_ROOT',root):
            stills=worker.job_directory(job['id'])/'workspace'/'stills'
            old=stills/'aaaaaaaaaaaa';old.mkdir(parents=True)
            for n in (30,60):(old/f'frame-{n:04d}.png').write_bytes(b'old')
            import os as _os,time as _time;_os.utime(old,(_time.time()-60,_time.time()-60))
            new=stills/'bbbbbbbbbbbb';new.mkdir()
            for n in (30,60,90,120,150):(new/f'frame-{n:04d}.png').write_bytes(b'png%d'%n)
            frames=self.client.get(live).json()['frames']
            self.assertEqual(frames,['bbbbbbbbbbbb/frame-0030.png','bbbbbbbbbbbb/frame-0090.png','bbbbbbbbbbbb/frame-0150.png'])
            self.assertEqual(self.client.get(live+'/bbbbbbbbbbbb/frame-0090.png').content,b'png90')
            for bad in ['/aaaaaaaaaaaa/frame-0030.png'.replace('aaaaaaaaaaaa','..'),'/bbbbbbbbbbbb/..%2Fsecret.png','/bbbbbbbbbbbb/source.txt']:
                self.assertEqual(self.client.get(live+bad).status_code,404,bad)
            self.client.app.state.visual.cancel(self.pid,job['id'])
            self.client.app.state.visual.finish(job['id'],claim['attempt_id'],{})
            self.assertEqual(self.client.get(live).json(),{'frames':[]})  # ended: no live view

    def test_the_course_pipeline_moves_chapters_one_step_at_a_time_and_never_retries(self):
        from cryptography.fernet import Fernet
        from services import chapters
        from services.visual.autopilot import Autopilot
        project,row,_=self.ready_scene()
        with self.store.connection() as conn:
            project=self.store._insert_scene(conn,self.store._read(conn,self.pid),chapters.chapter('第二句话。',None),1,'needs_voice')
        second=project['scenes'][1]['id']
        from datetime import date
        from unittest.mock import patch
        with patch('services.projects.estimates.PRICES_CHECKED_ON',date.today()):  # a quote, whenever the test runs
            plan=self.client.get(self.path+'/autopilot').json()
        self.assertEqual([c['steps'] for c in plan['chapters']],[['agent'],['voice','agent']])
        self.assertEqual((plan['agent']['chapters'],plan['agent']['max_turns_total']),(2,50))
        self.assertEqual(plan['voice']['quantity']['characters'],len('第二句话。'))
        self.assertEqual(plan['llm'],{'source':'env','model':'deepseek-flash'})
        body={'expected_revision':project['revision'],'confirmed':True,'max_turns':20}
        self.assertEqual(self.client.post(self.path+'/autopilot',json={**body,'confirmed':False}).status_code,422)
        started=self.client.post(self.path+'/autopilot',json=body).json()
        self.assertEqual((started['autopilot']['state'],started['autopilot']['scene_ids']),('running',[row['id'],second]))
        self.assertEqual(started['revision'],project['revision'])  # not a content change
        pilot=Autopilot(self.store)
        kind,agent_id=pilot.advance()[0]
        self.assertEqual(kind,'agent')
        self.assertEqual(self.client.app.state.visual.get_raw(self.pid,agent_id)['input']['max_turns'],20)
        self.assertEqual(pilot.advance(),[])  # one step at a time
        self.client.app.state.visual.cancel(self.pid,agent_id)  # this chapter's try ended without a version
        kind,voice_id=pilot.advance()[0]
        self.assertEqual(kind,'voice')
        with self.store.connection() as conn:conn.execute("UPDATE jobs SET state='failed',ended_at=now() WHERE id=%s",[voice_id])
        self.assertEqual(pilot.advance(),[('done',self.pid)])  # failed steps are not retried
        self.assertEqual(self.client.get('/api/projects/'+self.pid).json()['autopilot']['state'],'done')
        # A change of model settings after confirming stops a pipeline before its next Agent step.
        with self.store.connection() as conn:conn.execute("UPDATE jobs SET created_at=now()-interval '1 hour' WHERE project_id=%s",[self.pid])
        project=self.client.get('/api/projects/'+self.pid).json()
        self.client.post(self.path+'/autopilot',json={**body,'expected_revision':project['revision']})
        with patch.dict(os.environ,{'ACCOUNT_CREDENTIALS_KEY':Fernet.generate_key().decode()}):
            self.client.post('/api/auth/model-settings',json={'base_url':'https://api.example.com/v1','api_key':'k','model':'m'},headers={'Origin':'http://127.0.0.1:3000'})
            self.assertEqual(pilot.advance(),[('stopped','llm_changed')])
        self.assertEqual(self.client.get('/api/projects/'+self.pid).json()['autopilot']['reason'],'llm_changed')
        restarted=self.client.post(self.path+'/autopilot',json={**body,'expected_revision':project['revision']}).json()
        stopped=self.client.post(self.path+'/autopilot/stop',json={}).json()
        self.assertEqual((restarted['autopilot']['state'],stopped['autopilot']['state'],stopped['autopilot']['reason']),('running','stopped','user'))

    def test_the_course_streams_a_change_event_for_the_page(self):
        import services.api.app as api
        with patch.object(api,'EVENT_TICKS',1),self.client.stream('GET','/api/projects/'+self.pid+'/events') as response:
            self.assertEqual(response.headers['content-type'].split(';')[0],'text/event-stream')
            first=next(response.iter_lines())
            self.assertEqual(first,'event: change')
        self.client.cookies.clear()
        self.assertEqual(self.client.get('/api/projects/'+self.pid+'/events').status_code,401)

    def test_pending_audio_blocks_paid_visual_dispatch(self):
        project=self.client.get('/api/projects/'+self.pid).json()
        body={'scene_id':project['scenes'][0]['id'],'expected_revision':project['revision'],'confirmed':True,'max_turns':25}
        self.assertEqual(self.client.post(self.path+'/agent',json=body).status_code,409)
        self.assertEqual(self.client.get(self.path).json(),{'jobs':[]})

    def ready_scene(self,project=None):
        """A prepared scene with real measured audio on disk, as voicing and alignment would leave it."""
        import hashlib
        project=project or self.client.get('/api/projects/'+self.pid).json()
        row=project['scenes'][0];scene=row['scene'];text=scene['narration']['text']
        scene.update(duration_frames=60,captions=[{'text':text,'start_frame':0,'end_frame':60}])
        scene['narration'].update(audio_asset_id='voice',audio_start_frame=0)
        audio=b'RIFF-test-audio';(self.store.public/'generated').mkdir(parents=True,exist_ok=True);(self.store.public/'generated'/'voice.wav').write_bytes(audio)
        config=project['config'];config['assets']=[{'id':'voice','type':'audio','checksum':hashlib.sha256(audio).hexdigest(),'storage_key':'generated/voice.wav','duration_ms':2000}]
        with self.store.connection() as conn:
            conn.execute("UPDATE scenes SET scene=%s,state='ready' WHERE id=%s",[Jsonb(scene),row['id']])
            conn.execute('UPDATE projects SET config=%s WHERE id=%s',[Jsonb(config),self.pid])
        return project,row,text

    def test_breakdowns_from_text_link_and_upload_then_a_confirmed_formula(self):
        import subprocess,tempfile as tf
        from pathlib import Path
        from unittest.mock import patch
        from services.studio import breakdowns as bd, media
        from services.workflow.providers import ProviderError
        from services.tests.test_breakdowns import card, formula
        work=Path(tf.mkdtemp());self.addCleanup(lambda:subprocess.run(['rm','-rf',str(work)]))
        feeds=self.client.app.state.breakdowns
        with patch.object(bd,'WORK',work):
            # Pasted copy: queued, then the runner makes its card.
            made=self.client.post('/api/studio/breakdowns',json={'kind':'text','title':'对标文案','text':'你以为 RAG 答非所问是模型笨？其实是检索没找对。'})
            self.assertEqual((made.status_code,made.json()['state'],made.json()['source']['kind']),(201,'queued','text'))
            self.assertNotIn('text',made.json()['source'])                 # the pasted text is not echoed back
            with patch.object(bd,'call_json',return_value=bd.check_card(card())) as run:
                self.assertEqual(feeds.process_next(lambda owner:None),made.json()['id'])
            self.assertIn('只有文字资料',run.call_args.args[3]);self.assertEqual(run.call_args.args[5] if len(run.call_args.args)>5 else run.call_args.kwargs.get('kind','studio_breakdown'),'studio_breakdown')
            got=self.client.get('/api/studio/breakdowns/'+made.json()['id']).json()
            self.assertEqual((got['state'],got['card']['hook']['copy_type'],got['skill'][0]['name']),('succeeded','反常识','video-breakdown'))
            self.assertIsNone(feeds.process_next(lambda owner:None))       # nothing left
            # A link whose page has no usable text is refused; one with text is queued.
            with patch('services.workflow.research.extract_url_content',return_value={'title':'空页','content':''}):
                self.assertEqual(self.client.post('/api/studio/breakdowns',json={'kind':'link','url':'https://example.com/a'}).json()['code'],'not_ready')
            with patch('services.workflow.research.extract_url_content',return_value={'title':'B站视频','content':'字幕：'+'讲清楚检索增强生成的流程'*3,'platform_label':'B站'}):
                link=self.client.post('/api/studio/breakdowns',json={'kind':'link','url':'https://www.bilibili.com/video/BV1'}).json()
            self.assertEqual((link['source']['platform'],link['state']),('B站','queued'))
            with patch.object(bd,'call_json',side_effect=ProviderError('studio_breakdown','invalid_response','模型返回的结果不符合要求')):
                feeds.process_next(lambda owner:None)
            failed=self.client.get('/api/studio/breakdowns/'+link['id']).json()
            self.assertEqual(failed['state'],'failed');self.assertIn('拆解结果不合格',failed['error']);self.assertNotIn('invalid_response',failed['error'])
            # A real (tiny) video: streamed upload, probed, keyframes taken here; transcription and the models are stubbed.
            video=work/'clip.mp4'
            subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','testsrc=size=320x240:rate=10:duration=6','-f','lavfi','-i','sine=frequency=440:duration=6',
                            '-shortest','-pix_fmt','yuv420p',str(video)],check=True)
            up=self.client.post('/api/studio/breakdowns/upload',content=video.read_bytes(),headers={'Content-Type':'video/mp4','X-Filename':'%E5%AF%B9%E6%A0%87.mp4'})
            self.assertEqual(up.status_code,201,up.text);up=up.json()
            self.assertEqual((up['source']['title'],up['source']['audio'],round(up['source']['duration'])),('对标.mp4',True,6))
            self.assertTrue(up['video_kept_until'])
            with patch.object(media,'transcribe',return_value=[{'start':0,'end':2.5,'text':'你以为'}]), \
                 patch.object(media,'describe_frames',side_effect=lambda llm,client,shots,owner:{t:f'第{t}秒画面' for t,_ in shots}), \
                 patch.object(bd,'call_json',return_value=bd.check_card(card())) as run:
                feeds.process_next(lambda owner:None)
            done=self.client.get('/api/studio/breakdowns/'+up['id']).json()
            self.assertEqual(done['state'],'succeeded',done['error'])
            self.assertEqual([f['t'] for f in done['frames']][:4],[0,1,2,3]);self.assertEqual(done['frames'][0]['description'],'第0秒画面')
            self.assertIn('0-2.5 你以为',run.call_args.args[3])
            frame=self.client.get('/api/studio/breakdowns/'+up['id']+'/frames/'+done['frames'][0]['file'])
            self.assertEqual((frame.status_code,frame.headers['content-type']),(200,'image/jpeg'))
            self.assertEqual(self.client.get('/api/studio/breakdowns/'+up['id']+'/frames/frame-0099.00.jpg').status_code,404)
            self.assertEqual(self.client.get('/api/studio/breakdowns/'+str(uuid.uuid4())).status_code,404)
            # Not a video, or not a video type: refused, nothing left on disk.
            bad=self.client.post('/api/studio/breakdowns/upload',content=b'not a video',headers={'Content-Type':'video/mp4','X-Filename':'x.mp4'})
            self.assertEqual(bad.status_code,422)
            self.assertEqual(len(list((work/'uploads').iterdir())),1)
            self.assertEqual(self.client.post('/api/studio/breakdowns/upload',content=b'x',headers={'Content-Type':'text/plain'}).status_code,415)
            # A run that died is failed; the formula needs finished cards and is confirmed after editing.
            with self.store.connection() as conn:conn.execute("UPDATE breakdowns SET state='running',started_at=now()-interval '1 hour' WHERE id=%s",[link['id']])
            feeds.process_next(lambda owner:None)
            self.assertIn('处理超时',self.client.get('/api/studio/breakdowns/'+link['id']).json()['error'])
            with patch('services.api.app.resolve_llm',return_value=None),patch.object(bd,'call_json',return_value=bd.check_formula(formula())) as run:
                self.assertEqual(self.client.post('/api/studio/formulas',json={'breakdown_ids':[made.json()['id'],link['id']]}).json()['code'],'not_ready')
                f=self.client.post('/api/studio/formulas',json={'breakdown_ids':[made.json()['id'],up['id']]})
            self.assertEqual(f.status_code,201,f.text);f=f.json()
            self.assertIn('【拆解卡 2】对标.mp4',run.call_args.args[3]);self.assertFalse(f['confirmed'])
            self.assertEqual(self.client.post('/api/studio/formulas/'+f['id']+'/confirm',json={'formula':{**f['formula'],'steps':[]}}).status_code,422)
            confirmed=self.client.post('/api/studio/formulas/'+f['id']+'/confirm',json={'formula':{**f['formula'],'name':'我的三段式'}}).json()
            self.assertEqual((confirmed['confirmed'],confirmed['formula']['name']),(True,'我的三段式'))
            listed=self.client.get('/api/studio/breakdowns').json()
            self.assertEqual((len(listed['breakdowns']),listed['formulas'][0]['id']),(3,f['id']))
            self.assertNotIn('transcript',listed['breakdowns'][0])
            # Uploaded videos are deleted after their keep date; the card stays.
            with self.store.connection() as conn:conn.execute("UPDATE breakdowns SET video_expires_at=now()-interval '1 minute' WHERE id=%s",[up['id']])
            self.assertEqual(feeds.cleanup(),1);self.assertEqual(list((work/'uploads').iterdir()),[])
            after=self.client.get('/api/studio/breakdowns/'+up['id']).json()
            self.assertEqual((after['video_kept_until'],after['state']),(None,'succeeded'))
            # A failed breakdown can be queued again; an upload whose video is gone cannot; finished ones are deleted with their files.
            self.assertEqual(self.client.post('/api/studio/breakdowns/'+made.json()['id']+'/retry',json={}).json()['code'],'not_ready')
            again=self.client.post('/api/studio/breakdowns/'+link['id']+'/retry',json={}).json()
            self.assertEqual((again['state'],again['error']),('queued',None))
            with self.store.connection() as conn:conn.execute("UPDATE breakdowns SET state='failed' WHERE id=%s",[up['id']])
            self.assertIn('重新上传',self.client.post('/api/studio/breakdowns/'+up['id']+'/retry',json={}).json()['message'])
            frames=work/'breakdowns'/up['id'];self.assertTrue(frames.is_dir())
            self.assertEqual(self.client.post('/api/studio/breakdowns/'+up['id']+'/delete',json={}).json(),{'deleted':up['id']})
            self.assertFalse(frames.exists());self.assertEqual(self.client.get('/api/studio/breakdowns/'+up['id']).status_code,404)
            with self.store.connection() as conn:conn.execute("UPDATE breakdowns SET state='running',started_at=now() WHERE id=%s",[link['id']])
            self.assertEqual(self.client.post('/api/studio/breakdowns/'+link['id']+'/delete',json={}).json()['code'],'not_ready')
            self.assertEqual(self.client.post('/api/studio/formulas/'+f['id']+'/delete',json={}).json(),{'deleted':f['id']})
            self.assertEqual(self.client.get('/api/studio/breakdowns').json()['formulas'],[])
            self.assertEqual(self.client.post('/api/studio/formulas/'+f['id']+'/delete',json={}).status_code,404)

    def test_daily_topics_from_profile_to_feed_star_cap_and_the_daily_run(self):
        from datetime import date, datetime
        from unittest.mock import patch
        from services.studio import topics
        from services.tests.test_topics import reply
        evidence=[{'id':f'E{i}','text':f'样本{i}','source':{'title':f'样本{i}','url':f'https://x/{i}'}} for i in (1,2,3)]
        result=topics.check_cards(reply(),{'E1','E2','E3'})
        self.assertEqual(self.client.get('/api/studio/profile').json(),{'keywords':[],'daily_auto':False})
        with patch('services.api.app.resolve_llm',return_value=None),patch.object(topics,'collect',return_value=evidence),patch.object(topics,'generate',return_value=result) as made:
            self.assertEqual(self.client.post('/api/studio/topics/refresh',json={}).status_code,422)   # no keywords yet
            for bad in [{'keywords':[]},{'keywords':['x'*21]},{'keywords':['a'],'daily_auto':'yes'}]:
                self.assertEqual(self.client.post('/api/studio/profile',json=bad).status_code,422)
            self.assertEqual(self.client.post('/api/studio/profile',json={'keywords':['RAG','Agent'],'daily_auto':True}).json(),{'keywords':['RAG','Agent'],'daily_auto':True})
            feed=self.client.post('/api/studio/topics/refresh',json={'persona':{'name':'老李'}})
            self.assertEqual(feed.status_code,200,feed.text);feed=feed.json()
            self.assertEqual((len(feed['cards']),feed['trigger'],feed['keywords'],feed['skill']['name']),(5,'manual',['RAG','Agent'],'daily-topics'))
            self.assertEqual(made.call_args.args[2:4],(['RAG','Agent'],evidence));self.assertEqual(made.call_args.args[4],{'name':'老李'})
            got=self.client.get('/api/studio/topics').json()
            self.assertEqual((got['feed']['id'],got['days'],got['manual_left']),(feed['id'],[date.today().isoformat()],9))
            self.assertEqual(got['today'],date.today().isoformat())
            starred=self.client.post('/api/studio/topics/'+feed['id']+'/star',json={'index':0,'starred':True}).json()
            self.assertTrue(starred['cards'][0]['starred']);self.assertTrue(self.client.get('/api/studio/topics').json()['feed']['cards'][0]['starred'])
            self.assertEqual(self.client.post('/api/studio/topics/'+str(uuid.uuid4())+'/star',json={'index':0,'starred':True}).status_code,404)
            with patch.object(topics,'MANUAL_PER_DAY',1):
                self.assertEqual(self.client.post('/api/studio/topics/refresh',json={}).status_code,429)
            with patch.object(topics,'collect',return_value=evidence[:2]):
                self.assertEqual(self.client.post('/api/studio/topics/refresh',json={}).json()['code'],'not_ready')
            # The runner's daily step: once a day for accounts that turned it on, after 7:00.
            feeds=self.client.app.state.topics
            topics._attempts.clear();topics._last_check[0]=None
            self.assertEqual(feeds.daily(lambda owner:None,now=datetime.combine(date.today(),datetime.min.time()).replace(hour=6)),[])
            first=feeds.daily(lambda owner:None,now=datetime.combine(date.today(),datetime.min.time()).replace(hour=8))
            self.assertEqual(len(first),1)
            topics._attempts.clear();topics._last_check[0]=None
            self.assertEqual(feeds.daily(lambda owner:None,now=datetime.combine(date.today(),datetime.min.time()).replace(hour=9)),[])  # not twice
            self.assertEqual(self.client.get('/api/studio/topics').json()['feed']['trigger'],'daily')
            # A failed daily feed (paid) is not retried within the hour.
            from datetime import timedelta
            tomorrow=datetime.combine(date.today()+timedelta(days=1),datetime.min.time()).replace(hour=8)
            topics._attempts.clear();topics._last_check[0]=None
            with patch.object(feeds,'refresh',side_effect=RuntimeError('provider down')) as failing:
                self.assertEqual(feeds.daily(lambda owner:None,now=tomorrow),[])
                topics._last_check[0]=None
                self.assertEqual(feeds.daily(lambda owner:None,now=tomorrow+timedelta(minutes=30)),[])
                self.assertEqual(failing.call_count,1)
                topics._last_check[0]=None
                feeds.daily(lambda owner:None,now=tomorrow+timedelta(minutes=61))
                self.assertEqual(failing.call_count,2)
            self.client.post('/api/studio/profile',json={'keywords':['RAG'],'daily_auto':False})
        self.assertEqual(self.client.get('/api/studio/topics?day=bad').status_code,422)
        self.client.post('/api/auth/logout',json={})
        self.assertEqual(self.client.get('/api/studio/topics').status_code,401)

    def test_a_course_with_evidence_is_voiced_and_generated_only_after_its_content_review_passes(self):
        from services.tests.test_review import BRIEF
        text='公开研究显示，RAG对幻觉的抑制幅度大约在30%到50%。\n\n据统计，九成企业已经上线RAG。'
        project=self.client.post('/api/projects',json={'title':'审核','source_text':text,'research':BRIEF}).json()
        pid=project['id'];base='/api/projects/'+pid
        self.assertEqual((len(project['config']['evidence']),project['config']['review']),(2,{'required':True}))
        self.assertEqual(project['config']['evidence'][0]['source']['url'],'https://example.com/a')
        scene=project['scenes'][0]
        voice=lambda: self.client.post('/api/scenes/'+scene['id']+'/voice',json={'expected_revision':scene['revision']})
        refused=voice();self.assertEqual((refused.status_code,refused.json()['code']),(409,'review_required'));self.assertIn('先通过内容审核',refused.json()['message'])
        pilot=self.client.post(base+'/visual/autopilot',json={'expected_revision':project['revision'],'confirmed':True,'max_turns':5})
        self.assertEqual(pilot.json()['code'],'review_required')
        agent=self.client.post(base+'/visual/agent',json={'scene_id':scene['id'],'expected_revision':project['revision'],'confirmed':True,'max_turns':5})
        self.assertEqual(agent.json()['code'],'review_required')
        # The review: the 30–50% figure is secondhand (a warning), the invented 「九成」 has no source (blocking).
        self.assertEqual(self.client.get(base+'/review').json(),{'required':True,'result':None,'overrides':{},'dismissed':{},'current':False,'level':None,'evidence':2})
        state=self.client.post(base+'/review',json={}).json()
        self.assertEqual((state['required'],state['current'],state['level']),(True,True,'block'))
        self.assertEqual(state['result']['counts']['secondhand'],1);self.assertEqual(state['result']['counts']['unsourced'],1)
        block=next(i for i in state['result']['items'] if i['severity']=='block')
        self.assertIn('九成企业',block['text'])
        self.assertIn('还有 1 条阻断项',voice().json()['message'])
        warn=next(i for i in state['result']['items'] if i['severity']=='warn' and i['kind']=='claim')
        self.assertEqual(self.client.post(base+'/review/override',json={'item_id':warn['id'],'note':'x'}).status_code,404)  # only blocking items
        self.assertEqual(self.client.post(base+'/review/override',json={'item_id':block['id'],'note':''}).status_code,422)
        state=self.client.post(base+'/review/override',json={'item_id':block['id'],'note':'已在行业报告第 3 页核实'}).json()
        self.assertEqual((state['level'],state['overrides'][block['id']]['note']),('warn','已在行业报告第 3 页核实'))
        # Reminders and suggestions can be set aside (and brought back); blocking items cannot, they need a note.
        self.assertEqual(self.client.post(base+'/review/dismiss',json={'item_id':block['id'],'dismissed':True}).status_code,404)
        self.assertEqual(self.client.post(base+'/review/dismiss',json={'item_id':warn['id'],'dismissed':'yes'}).status_code,422)
        state=self.client.post(base+'/review/dismiss',json={'item_id':warn['id'],'dismissed':True}).json()
        self.assertIn(warn['id'],state['dismissed'])
        again=self.client.post(base+'/review',json={}).json()          # a new run keeps what was set aside or confirmed
        self.assertEqual((warn['id'] in again['dismissed'],block['id'] in again['overrides']),(True,True))
        self.assertNotIn(warn['id'],self.client.post(base+'/review/dismiss',json={'item_id':warn['id'],'dismissed':False}).json()['dismissed'])
        self.assertEqual(voice().status_code,202)
        self.assertEqual(self.client.get(base).json()['revision'],project['revision'])  # review state is not a content change
        # Editing the narration makes the review stale; turning review off lifts the gate.
        with self.store.connection() as conn:conn.execute("UPDATE jobs SET state='cancelled' WHERE project_id=%s AND state IN ('queued','running')",[pid])
        current=self.client.get(base).json();first=current['scenes'][0]
        edited=self.client.patch(base+'/visual/chapters/'+first['id'],json={'expected_revision':current['revision'],'narration':'据统计，九成企业已经上线了RAG系统。'})
        self.assertEqual(edited.status_code,200,edited.text)
        first=edited.json()['scenes'][0]
        stale=self.client.post('/api/scenes/'+first['id']+'/voice',json={'expected_revision':first['revision']})
        self.assertIn('请重新运行内容审核',stale.json()['message'])
        self.assertFalse(self.client.get(base).json()['config']['review'].get('result') is None)
        self.assertFalse(self.client.post(base+'/review/required',json={'required':False}).json()['required'])
        self.assertEqual(self.client.post('/api/scenes/'+first['id']+'/voice',json={'expected_revision':first['revision']}).status_code,202)
        # A course created without evidence is not gated; the standalone review needs no course.
        plain=self.client.get('/api/projects/'+self.pid).json()
        self.assertNotIn('review',plain['config'])
        alone=self.client.post('/api/studio/review',json={'source_text':text,'manuscript_format':'plain','research':BRIEF})
        self.assertEqual((alone.status_code,alone.json()['level'],len(alone.json()['evidence'])),(200,'block',2))
        self.assertEqual(self.client.post('/api/studio/review',json={'source_text':text,'research':{'facts':[]}}).status_code,422)

    def test_chapters_can_be_edited_split_merged_and_deleted_and_lose_their_voice(self):
        project,row,text=self.ready_scene()  # '先读代码。再修改文件。' as one voiced chapter
        base=self.path+'/chapters/'+row['id']
        texts=lambda p:[s['scene']['narration']['text'] for s in p['scenes']]
        for body in [{'expected_revision':project['revision'],'narration':''},{'expected_revision':project['revision'],'narration':'x'*801},{'expected_revision':project['revision']}]:
            self.assertEqual(self.client.patch(base,json=body).status_code,422)
        self.assertEqual(self.client.patch(base,json={'expected_revision':project['revision']+1,'narration':'改'}).status_code,409)
        edited=self.client.patch(base,json={'expected_revision':project['revision'],'narration':'先读代码。然后修改文件。'})
        self.assertEqual(edited.status_code,200,edited.text);edited=edited.json()
        chapter=edited['scenes'][0]
        self.assertEqual((chapter['state'],chapter['revision']),('needs_voice',row['revision']+1))
        self.assertNotIn('audio_asset_id',chapter['scene']['narration']);self.assertNotIn('captions',chapter['scene'])
        split=self.client.post(base+'/split',json={'expected_revision':edited['revision'],'at':5}).json()
        self.assertEqual(texts(split),['先读代码。','然后修改文件。'])
        self.assertTrue(all(s['state']=='needs_voice' for s in split['scenes']))
        for at in [0,13]:self.assertEqual(self.client.post(base+'/split',json={'expected_revision':split['revision'],'at':at}).status_code,422)
        last=split['scenes'][1]['id']
        self.assertEqual(self.client.post(self.path+'/chapters/'+last+'/merge-next',json={'expected_revision':split['revision']}).status_code,422)
        merged=self.client.post(base+'/merge-next',json={'expected_revision':split['revision']}).json()
        self.assertEqual(texts(merged),['先读代码。然后修改文件。'])
        self.assertEqual(self.client.post(base+'/delete',json={'expected_revision':merged['revision'],'confirmed':True}).status_code,422)  # keep one
        again=self.client.post(base+'/split',json={'expected_revision':merged['revision'],'at':5}).json()
        self.assertEqual(self.client.post(base+'/delete',json={'expected_revision':again['revision'],'confirmed':False}).status_code,422)
        deleted=self.client.post(base+'/delete',json={'expected_revision':again['revision'],'confirmed':True}).json()
        self.assertEqual(texts(deleted),['然后修改文件。'])
        # A queued job blocks editing; another user's project is not reachable.
        _,ready,_=self.ready_scene(deleted)
        current=self.client.get('/api/projects/'+self.pid).json()
        job=self.client.post(self.path+'/agent',json={'scene_id':ready['id'],'expected_revision':current['revision'],'confirmed':True,'max_turns':25}).json()
        self.assertEqual(self.client.patch(self.path+'/chapters/'+ready['id'],json={'expected_revision':current['revision'],'narration':'改'}).status_code,409)
        self.client.post(self.path+'/'+job['id']+'/cancel',json={})

    def test_agent_request_requires_confirmed_turn_limit_and_measured_audio(self):
        project=self.client.get('/api/projects/'+self.pid).json()
        body={'scene_id':project['scenes'][0]['id'],'expected_revision':project['revision'],'confirmed':True,'max_turns':25}
        self.assertEqual(self.client.post(self.path+'/agent',json=body).status_code,409)  # no voice yet
        project,row,_=self.ready_scene(project)
        body.update(scene_id=row['id'],expected_revision=project['revision'])
        for change in [{'confirmed':False},{'max_turns':0},{'max_turns':26},{'max_turns':True}]:
            response=self.client.post(self.path+'/agent',json={**body,**change})
            self.assertIn(response.status_code,(400,422),change)
        self.assertEqual(self.client.get(self.path).json(),{'jobs':[]})
        job=self.client.post(self.path+'/agent',json=body).json()
        self.assertEqual((job['kind'],job['state'],job['input_summary']['model'],job['input_summary']['max_turns']),('agent','queued','deepseek-flash-thinking',25))
        self.assertEqual(self.client.post(self.path+'/agent',json=body).json()['id'],job['id'])  # identical request reuses the job
        # Leave no queued job behind: workers in other tests claim the oldest queued job of their lane.
        self.assertEqual(self.client.post(self.path+'/'+job['id']+'/cancel',json={}).json()['state'],'cancelled')

    def test_the_owners_model_is_frozen_at_submission_and_a_later_change_stops_the_job(self):
        from cryptography.fernet import Fernet
        from services.visual import worker
        key=Fernet.generate_key().decode()
        with patch.dict(os.environ,{'ACCOUNT_CREDENTIALS_KEY':key,'DEEPSEEK_API_KEY':'sk-server','DATABASE_URL':'postgresql://secret'}),\
             patch.object(worker,'WORK_ROOT',self.store.public.resolve()/'visual'),patch.object(worker,'_stop'):
            saved=self.client.post('/api/auth/model-settings',json={'base_url':'https://api.example.com/v1','api_key':'sk-own','model':'qwen-plus'},headers={'Origin':'http://127.0.0.1:3000'})
            self.assertEqual(saved.status_code,200,saved.text)
            project,row,_=self.ready_scene()
            body={'scene_id':row['id'],'expected_revision':project['revision'],'confirmed':True,'max_turns':25}
            job=self.client.post(self.path+'/agent',json=body).json()
            self.assertEqual(job['input_summary']['llm'],{'source':'account','model':'qwen-plus'})
            raw=self.client.app.state.visual.get_raw(self.pid,job['id'])
            self.assertEqual(raw['input']['llm']['base_url'],'https://api.example.com/v1')
            self.assertNotIn('sk-own',json.dumps(raw['input']))
            # Changed after confirming: never runs with the new settings, nothing launched.
            self.client.post('/api/auth/model-settings',json={'base_url':'https://api.example.com/v1','api_key':'','model':'qwen-max'},headers={'Origin':'http://127.0.0.1:3000'})
            done=worker.run_once(self.client.app.state.visual,launcher=lambda *a,**k:self.fail('launched with changed settings'))
            self.assertEqual(done['state'],'failed');self.assertIn('模型配置在提交后变更',done['error']);self.assertEqual(done['error_code'],'agent_llm_changed')
            # Unchanged: the child gets the owner's key and not the server's.
            again=self.client.post(self.path+'/agent',json=body).json()
            seen={}
            def launcher(command,**options):
                seen.update(env=options['env']);raise RuntimeError('stop here')
            worker.run_once(self.client.app.state.visual,launcher=launcher)
            self.assertEqual((seen['env']['ACCOUNT_LLM_API_KEY'],seen['env']['ACCOUNT_LLM_MODEL']),('sk-own','qwen-max'))
            self.assertNotIn('DEEPSEEK_API_KEY',seen['env']);self.assertNotIn('ACCOUNT_CREDENTIALS_KEY',seen['env'])
            self.assertEqual(again['input_summary']['llm']['model'],'qwen-max')

    def run_agent_job(self,write,check=lambda job:None):
        from services.visual import worker
        project,row,text=self.ready_scene()
        job=self.client.post(self.path+'/agent',json={'scene_id':row['id'],'expected_revision':project['revision'],'confirmed':True,'max_turns':25}).json()
        seen={}
        def launcher(command,**options):
            seen.update(command=command,env=options['env'],input=json.loads(Path(command[-2]).read_text()))
            output=Path(command[-1]);output.mkdir();write(output)
            process=Mock();process.poll.return_value=0;process.returncode=0
            return process
        root=self.store.public.resolve()/'visual'
        with patch.dict(os.environ,{'DEEPSEEK_API_KEY':'sk-test','DATABASE_URL':'postgresql://secret'}),patch.object(worker,'WORK_ROOT',root),patch.object(worker,'_stop'):
            done=worker.run_once(self.client.app.state.visual,launcher=launcher)
            check(job)  # files live under the patched work root
        return job,done,seen,text

    def test_a_passed_agent_version_can_be_revised_with_feedback(self):
        from services.visual import worker
        import hashlib
        source='export default function Scene(){return null;}'
        sha=hashlib.sha256(source.encode()).hexdigest()
        def write(output):
            (output/'source.txt').write_text(source);(output/'video.mp4').write_bytes(b'mp4');(output/'video.srt').write_text('1\n')
            (output/'stills').mkdir();(output/'stills'/'frame-30.png').write_bytes(b'png')
            (output/'result.json').write_text(json.dumps({'status':'passed','model':'deepseek-flash-thinking','turns':4,'requests_dispatched':4,
                'usage':{'inputTokens':1,'outputTokens':1,'cachedInputTokens':0},'sha256':sha,'finish_by':'model',
                'frames':['stills/frame-30.png'],'video':'video.mp4','srt':'video.srt'}))
        def check(job):
            project=self.client.get('/api/projects/'+self.pid).json();row=project['scenes'][0]
            body={'scene_id':row['id'],'expected_revision':project['revision'],'confirmed':True,'max_turns':25}
            for bad in [{'revise':job['id']},{'feedback':'放大'},{'revise':job['id'],'feedback':'   '},{'revise':job['id'],'feedback':'x'*2001},{'revise':str(uuid.uuid4()),'feedback':'放大'}]:
                self.assertIn(self.client.post(self.path+'/agent',json={**body,**bad}).status_code,(404,409,422),bad)
            revised=self.client.post(self.path+'/agent',json={**body,'revise':job['id'],'feedback':' 把流程图画大一些 '})
            self.assertEqual(revised.status_code,202,revised.text);revised=revised.json()
            self.assertEqual((revised['input_summary']['revision_of'],revised['input_summary']['feedback']),(job['id'],'把流程图画大一些'))
            seen={}
            def launcher(command,**options):
                seen.update(input=json.loads(Path(command[-2]).read_text()))
                process=Mock();process.poll.return_value=0;process.returncode=0;return process
            worker.run_once(self.client.app.state.visual,launcher=launcher)
            self.assertEqual(seen['input']['revision']['feedback'],'把流程图画大一些')
            self.assertEqual(seen['input']['revision']['sha256'],sha)
            self.assertEqual(Path(seen['input']['revision']['source_file']).read_text(),source)
        job,done,_,_=self.run_agent_job(write,check)
        self.assertEqual(done['state'],'succeeded',done.get('error'))

    def test_agent_job_runs_the_scene_agent_and_publishes_a_voiced_video(self):
        source='export default function Scene(){return null;}'
        def write(output):
            (output/'source.txt').write_text(source);(output/'video.mp4').write_bytes(b'mp4');(output/'video.srt').write_text('1\n')
            (output/'stills').mkdir();(output/'stills'/'frame-30.png').write_bytes(b'png')
            (output/'result.json').write_text(json.dumps({'status':'passed','model':'deepseek-flash-thinking','turns':6,'requests_dispatched':6,
                'usage':{'inputTokens':70000,'outputTokens':19000,'cachedInputTokens':66000},'sha256':'c'*64,'finish_by':'model',
                'frames':['stills/frame-30.png'],'video':'video.mp4','srt':'video.srt'}))
        def files(job):
            video=self.client.get(self.path+'/'+job['id']+'/files/video.mp4')
            self.assertEqual((video.status_code,video.content),(200,b'mp4'))
            self.assertIn('captions.srt',self.client.get(self.path+'/'+job['id']+'/files/video.srt').headers['content-disposition'])
            self.assertEqual(self.client.get(self.path+'/'+job['id']+'/files/source.txt').text,source)
            self.assertEqual(self.client.get(self.path+'/'+job['id']+'/files/stills/frame-30.png').content,b'png')
        job,done,seen,text=self.run_agent_job(write,files)
        self.assertEqual(done['state'],'succeeded',done.get('error'))
        self.assertTrue(seen['command'][1].endswith('scripts/scene-agent-job.ts'))
        self.assertEqual(seen['env'].get('DEEPSEEK_API_KEY'),'sk-test');self.assertNotIn('DATABASE_URL',seen['env'])
        self.assertEqual((seen['input']['model'],seen['input']['max_turns'],seen['input']['brief']['narration']),('deepseek-flash-thinking',25,text))
        self.assertTrue(Path(seen['input']['audio_file']).is_file())
        public=self.client.get(self.path).json()['jobs'][0]
        self.assertEqual((public['result']['status'],public['result']['turns'],public['result']['finish_by']),('passed',6,'model'))
        self.assertNotIn('_files',public['result'])

    def test_a_new_theme_restyles_a_passed_version_without_a_model_call(self):
        from services.visual import worker
        import hashlib
        source='export default function Scene(){return null;}'
        sha=hashlib.sha256(source.encode()).hexdigest()
        def write(output):
            (output/'source.txt').write_text(source);(output/'video.mp4').write_bytes(b'mp4');(output/'video.srt').write_text('1\n')
            (output/'stills').mkdir();(output/'stills'/'frame-30.png').write_bytes(b'png')
            (output/'result.json').write_text(json.dumps({'status':'passed','model':'deepseek-flash-thinking','turns':4,'requests_dispatched':4,
                'usage':{'inputTokens':1,'outputTokens':1,'cachedInputTokens':0},'sha256':sha,'finish_by':'model',
                'frames':['stills/frame-30.png'],'video':'video.mp4','srt':'video.srt'}))
        def check(job):
            project=self.client.get('/api/projects/'+self.pid).json()
            url=self.path+'/'+job['id']+'/restyle'
            self.assertEqual(self.client.post(url,json={'expected_revision':project['revision']}).status_code,422)  # already in this theme
            project=self.client.patch('/api/projects/'+self.pid+'/theme',json={'expected_revision':project['revision'],'theme_id':'paper-press'}).json()
            self.assertEqual(self.client.post(url,json={'expected_revision':project['revision']-1}).status_code,409)
            restyle=self.client.post(url,json={'expected_revision':project['revision']})
            self.assertEqual(restyle.status_code,202,restyle.text);restyle=restyle.json()
            self.assertEqual((restyle['kind'],restyle['input_summary']['agent_id'],restyle['input_summary']['theme_id']),('restyle',job['id'],'paper-press'))
            self.assertEqual(self.client.post(url,json={'expected_revision':project['revision']}).json()['id'],restyle['id'])  # deduplicated
            self.assertIsNone(worker.run_once(self.client.app.state.visual,lane='workflow',launcher=lambda *a,**k:self.fail('wrong lane')))
            seen={}
            def launcher(command,**options):
                seen.update(command=command,env=options['env'],input=json.loads(Path(command[-2]).read_text()))
                output=Path(command[-1]);output.mkdir()
                (output/'video.mp4').write_bytes(b'paper');(output/'video.srt').write_text('1\n')
                (output/'result.json').write_text(json.dumps({'video':'video.mp4','srt':'video.srt','durationInFrames':60}))
                process=Mock();process.poll.return_value=0;process.returncode=0;return process
            done=worker.run_once(self.client.app.state.visual,lane='render',launcher=launcher)
            self.assertEqual(done['state'],'succeeded',done.get('error'))
            self.assertTrue(seen['command'][1].endswith('scene-agent-course-job.ts'))
            self.assertNotIn('DEEPSEEK_API_KEY',seen['env'])
            self.assertEqual(seen['input']['theme']['id'],'paper-press')
            self.assertEqual(Path(seen['input']['chapters'][0]['source_file']).read_text(),source)
            listed=lambda job_id:next(j for j in self.client.get(self.path).json()['jobs'] if j['id']==job_id)
            self.assertTrue(listed(done['id'])['current'])
            self.assertEqual(self.client.get(self.path+'/'+done['id']+'/files/video.mp4').content,b'paper')
            # Another theme change makes the restyled preview historical; the Agent version itself stays current.
            project=self.client.get('/api/projects/'+self.pid).json()
            self.client.patch('/api/projects/'+self.pid+'/theme',json={'expected_revision':project['revision'],'theme_id':'chalk-garden'})
            self.assertFalse(listed(done['id'])['current'])
            self.assertTrue(listed(job['id'])['current'])
        job,done,_,_=self.run_agent_job(write,check)
        self.assertEqual(done['state'],'succeeded',done.get('error'))

    def test_a_version_made_with_the_kit_is_re_rendered_with_its_frozen_kit(self):
        from services.visual import worker
        import hashlib
        source="import React from 'react';import {Box} from './kit';export default function Scene(){return null;}"
        kit='export function Box(){return null;}\n'
        def write(output):
            (output/'source.txt').write_text(source);(output/'kit.txt').write_text(kit)
            (output/'video.mp4').write_bytes(b'mp4');(output/'video.srt').write_text('1\n')
            (output/'stills').mkdir();(output/'stills'/'frame-30.png').write_bytes(b'png')
            (output/'result.json').write_text(json.dumps({'status':'passed','model':'deepseek-flash-thinking','turns':4,'requests_dispatched':4,
                'usage':{'inputTokens':1,'outputTokens':1,'cachedInputTokens':0},'sha256':hashlib.sha256(source.encode()).hexdigest(),'finish_by':'model',
                'frames':['stills/frame-30.png'],'video':'video.mp4','srt':'video.srt','kit':'kit.txt'}))
        def check(job):
            self.assertEqual(self.client.get(self.path+'/'+job['id']+'/files/kit.txt').text,kit)
            project=self.client.get('/api/projects/'+self.pid).json()
            project=self.client.patch('/api/projects/'+self.pid+'/theme',json={'expected_revision':project['revision'],'theme_id':'paper-press'}).json()
            restyle=self.client.post(self.path+'/'+job['id']+'/restyle',json={'expected_revision':project['revision']})
            self.assertEqual(restyle.status_code,202,restyle.text)
            seen={}
            def launcher(command,**options):
                seen.update(input=json.loads(Path(command[-2]).read_text()))
                output=Path(command[-1]);output.mkdir()
                (output/'video.mp4').write_bytes(b'paper');(output/'video.srt').write_text('1\n')
                (output/'result.json').write_text(json.dumps({'video':'video.mp4','srt':'video.srt','durationInFrames':60}))
                process=Mock();process.poll.return_value=0;process.returncode=0;return process
            done=worker.run_once(self.client.app.state.visual,lane='render',launcher=launcher)
            self.assertEqual(done['state'],'succeeded',done.get('error'))
            chapter=seen['input']['chapters'][0]
            self.assertEqual((Path(chapter['kit_file']).read_text(),chapter['kit_sha256']),(kit,hashlib.sha256(kit.encode()).hexdigest()))
        job,done,_,_=self.run_agent_job(write,check)
        self.assertEqual(done['state'],'succeeded',done.get('error'))

    def test_a_course_card_shows_a_still_of_its_latest_passed_video(self):
        import hashlib
        listed=lambda:next(p for p in self.client.get('/api/projects').json() if p['id']==self.pid)
        self.assertEqual((listed()['thumbnail'],listed()['theme_id']),(None,'blueprint'))
        source='export default function Scene(){return null;}'
        def write(output):
            (output/'source.txt').write_text(source);(output/'video.mp4').write_bytes(b'mp4');(output/'video.srt').write_text('1\n')
            (output/'stills').mkdir()
            for n in (30,60,90):(output/'stills'/f'frame-{n}.png').write_bytes(b'png')
            (output/'result.json').write_text(json.dumps({'status':'passed','model':'deepseek-flash-thinking','turns':4,'requests_dispatched':4,
                'usage':{'inputTokens':1,'outputTokens':1,'cachedInputTokens':0},'sha256':hashlib.sha256(source.encode()).hexdigest(),'finish_by':'model',
                'frames':['stills/frame-30.png','stills/frame-60.png','stills/frame-90.png'],'video':'video.mp4','srt':'video.srt'}))
        job,done,_,_=self.run_agent_job(write)
        self.assertEqual(done['state'],'succeeded',done.get('error'))
        self.assertEqual(listed()['thumbnail'],{'job_id':job['id'],'file':'stills/frame-60.png'})

    def revoice(self,audio=b'RIFF-new-recording',duration=72):
        """A new recording of the same words: another audio asset, other durations, same captions text."""
        import hashlib
        (self.store.public/'generated'/'voice2.wav').write_bytes(audio)
        with self.store.connection() as conn:
            project=self.store._read(conn,self.pid);row=project['scenes'][0];scene=copy.deepcopy(row['scene'])
            text=scene['narration']['text']
            scene.update(duration_frames=duration,captions=[{'text':text,'start_frame':0,'end_frame':duration}])
            scene['narration']['audio_asset_id']='voice2'
            config=copy.deepcopy(project['config'])
            config['assets'].append({'id':'voice2','type':'audio','storage_key':'generated/voice2.wav','checksum':hashlib.sha256(audio).hexdigest(),'duration_ms':duration*1000//30})
            conn.execute('UPDATE projects SET config=%s,revision=revision+1 WHERE id=%s',[Jsonb(config),self.pid])
            conn.execute('UPDATE scenes SET scene=%s,revision=revision+1 WHERE id=%s',[Jsonb(scene),row['id']])

    def test_a_retimable_version_survives_a_new_recording_and_is_re_rendered_on_it(self):
        import hashlib
        from services.visual import worker
        source='export default function Scene({timing}:any){return null;}'
        sha=hashlib.sha256(source.encode()).hexdigest()
        def write(output,retimable=True):
            (output/'source.txt').write_text(source);(output/'video.mp4').write_bytes(b'mp4');(output/'video.srt').write_text('1\n')
            (output/'stills').mkdir();(output/'stills'/'frame-30.png').write_bytes(b'png')
            (output/'result.json').write_text(json.dumps({'status':'passed','model':'deepseek-flash-thinking','turns':4,'requests_dispatched':4,
                'usage':{'inputTokens':1,'outputTokens':1,'cachedInputTokens':0},'sha256':sha,'finish_by':'model','retimable':retimable,
                'frames':['stills/frame-30.png'],'video':'video.mp4','srt':'video.srt'}))
        job,done,_,_=self.run_agent_job(write)
        self.assertEqual(done['state'],'succeeded',done.get('error'))
        accepted=self.client.post(self.path+'/'+job['id']+'/accept',json={'confirmed':True,'sha256':sha})
        self.assertEqual(accepted.status_code,200,accepted.text)
        listed=lambda job_id:next(j for j in self.client.get(self.path).json()['jobs'] if j['id']==job_id)
        self.assertEqual((listed(job['id'])['input_summary']['retimable'],listed(job['id'])['input_summary']['timing_current']),(True,True))
        self.revoice()
        after=listed(job['id'])
        self.assertTrue(after['current']);self.assertTrue(after['accepted'])        # the words did not change
        self.assertEqual(after['input_summary']['timing_current'],False)          # its own video is on the old recording
        visual=self.client.app.state.visual
        with self.store.connection() as conn:conn.execute("UPDATE jobs SET result=result-'retimable' WHERE kind='agent' AND project_id<>%s",[self.pid])
        restyle=visual.retime_stale()
        self.assertEqual((restyle['kind'],restyle['input_summary']['agent_id']),('restyle',job['id']))
        raw=visual.get_raw(self.pid,restyle['id'])
        self.assertEqual(raw['input']['asset']['id'],'voice2');self.assertEqual(raw['input']['scene']['duration_frames'],72)
        self.assertIsNone(visual.retime_stale())  # one re-render per recording
        # The export renders every chapter on its current recording.
        with self.store.connection() as conn:conn.execute("UPDATE jobs SET state='cancelled' WHERE id=%s",[restyle['id']])
        project=self.client.get('/api/projects/'+self.pid).json()
        export=self.client.post(self.path+'/export',json={'expected_revision':project['revision'],'confirmed':True})
        self.assertEqual(export.status_code,202,export.text)
        chapter=visual.get_raw(self.pid,export.json()['id'])['input']['chapters'][0]
        self.assertEqual((chapter['asset']['id'],chapter['scene']['duration_frames']),('voice2',72))
        self.assertTrue(listed(export.json()['id'])['current'])

    def test_a_version_with_fixed_frames_does_not_survive_a_new_recording(self):
        import hashlib
        source='export default function Scene(){return null;}'
        sha=hashlib.sha256(source.encode()).hexdigest()
        def write(output):
            (output/'source.txt').write_text(source);(output/'video.mp4').write_bytes(b'mp4');(output/'video.srt').write_text('1\n')
            (output/'stills').mkdir();(output/'stills'/'frame-30.png').write_bytes(b'png')
            (output/'result.json').write_text(json.dumps({'status':'passed','model':'deepseek-flash-thinking','turns':4,'requests_dispatched':4,
                'usage':{'inputTokens':1,'outputTokens':1,'cachedInputTokens':0},'sha256':sha,'finish_by':'model',
                'frames':['stills/frame-30.png'],'video':'video.mp4','srt':'video.srt'}))
        job,done,_,_=self.run_agent_job(write)
        self.client.post(self.path+'/'+job['id']+'/accept',json={'confirmed':True,'sha256':sha})
        self.revoice()
        after=next(j for j in self.client.get(self.path).json()['jobs'] if j['id']==job['id'])
        self.assertFalse(after['current']);self.assertNotIn('retimable',after['input_summary'])
        mine=lambda r:r is not None and r['project_id']==self.pid  # other tests' projects share the database
        self.assertFalse(mine(self.client.app.state.visual.retime_stale()))

    def test_accepted_agent_video_exports_through_the_agent_course_renderer(self):
        from services.visual import worker
        source='export default function Scene(){return null;}'
        import hashlib
        sha=hashlib.sha256(source.encode()).hexdigest()
        def write(output):
            (output/'source.txt').write_text(source);(output/'video.mp4').write_bytes(b'mp4');(output/'video.srt').write_text('1\n')
            (output/'stills').mkdir();(output/'stills'/'frame-30.png').write_bytes(b'png')
            (output/'result.json').write_text(json.dumps({'status':'passed','model':'deepseek-flash-thinking','turns':4,'requests_dispatched':4,
                'usage':{'inputTokens':1,'outputTokens':1,'cachedInputTokens':0},'sha256':sha,'finish_by':'model',
                'frames':['stills/frame-30.png'],'video':'video.mp4','srt':'video.srt'}))
        root=self.store.public.resolve()/'visual'
        def check(job):
            project=self.client.get('/api/projects/'+self.pid).json()
            export=self.client.post(self.path+'/export',json={'expected_revision':project['revision'],'confirmed':True})
            self.assertEqual(export.status_code,409)  # not accepted yet
            self.assertEqual(self.client.post(self.path+'/'+job['id']+'/accept',json={'confirmed':True,'sha256':'0'*64}).status_code,409)
            accepted=self.client.post(self.path+'/'+job['id']+'/accept',json={'confirmed':True,'sha256':sha})
            self.assertEqual(accepted.status_code,200,accepted.text);self.assertTrue(accepted.json()['result']['accepted'])
            export=self.client.post(self.path+'/export',json={'expected_revision':project['revision'],'confirmed':True})
            self.assertEqual(export.status_code,202,export.text);export=export.json()
            seen={}
            def launcher(command,**options):
                seen.update(command=command,input=json.loads(Path(command[-2]).read_text()))
                output=Path(command[-1]);output.mkdir()
                (output/'video.mp4').write_bytes(b'course');(output/'video.srt').write_text('1\n')
                (output/'result.json').write_text(json.dumps({'video':'video.mp4','srt':'video.srt','durationInFrames':60}))
                process=Mock();process.poll.return_value=0;process.returncode=0
                return process
            done=worker.run_once(self.client.app.state.visual,lane='render',launcher=launcher)
            self.assertEqual(done['state'],'succeeded',done.get('error'))
            self.assertTrue(seen['command'][1].endswith('scripts/scene-agent-course-job.ts'))
            [chapter]=seen['input']['chapters']
            self.assertEqual((chapter['kind'],chapter['sha256']),('agent',sha))
            self.assertEqual(Path(chapter['source_file']).read_text(),source)
            self.assertEqual(self.client.get(self.path+'/'+export['id']+'/files/video.mp4').content,b'course')
        self.run_agent_job(write,check)

    def test_agent_lease_outlives_the_default_240_seconds(self):
        project,row,_=self.ready_scene()
        job=self.client.post(self.path+'/agent',json={'scene_id':row['id'],'expected_revision':project['revision'],'confirmed':True,'max_turns':25}).json()
        jobs=self.client.app.state.visual
        claimed=jobs.claim('workflow');self.assertEqual(claimed['id'],job['id'])
        def age(seconds):
            with self.store.connection() as conn:
                conn.execute("UPDATE jobs SET started_at=now()-make_interval(secs=>%s) WHERE id=%s",[seconds,job['id']])
        age(300)  # chapters with many labels routinely take 4-6 minutes
        self.assertTrue(jobs.heartbeat(job['id'],claimed['attempt_id']))
        self.assertIsNone(jobs.claim('render'))  # recovery in the other lane must not expire it either
        self.assertEqual(self.client.get(self.path).json()['jobs'][0]['state'],'running')
        age(1900)
        self.assertFalse(jobs.heartbeat(job['id'],claimed['attempt_id']))

    def test_agent_progress_reaches_the_job_stage(self):
        from services.visual import worker
        from services.projects.store import StoreError
        project,row,_=self.ready_scene()
        job=self.client.post(self.path+'/agent',json={'scene_id':row['id'],'expected_revision':project['revision'],'confirmed':True,'max_turns':25}).json()
        jobs=self.client.app.state.visual
        claimed=jobs.claim('workflow')
        with tempfile.TemporaryDirectory() as directory:
            (Path(directory)/'workspace').mkdir()
            lines=['{"type":"start"}','{"type":"turn","turn":1}','{"type":"turn","turn":2}',
                   json.dumps({'type':'auto_check','text':'typecheck passed\naudit of frames 1: 2 high / 0 medium / 0 low'},separators=(',',':'),ensure_ascii=False)]
            (Path(directory)/'workspace'/'transcript.jsonl').write_text('\n'.join(lines)+'\n')
            stage=worker.agent_progress(directory)
        self.assertEqual(stage,'第 2 轮 · 检查发现 2 个需修正的问题')
        self.assertTrue(jobs.heartbeat(job['id'],claimed['attempt_id'],stage))
        self.assertEqual(self.client.get(self.path).json()['jobs'][0]['stage'],stage)
        with self.assertRaises(StoreError):jobs.heartbeat(job['id'],claimed['attempt_id'],'x'*121)
        self.assertEqual(self.client.post(self.path+'/'+job['id']+'/cancel',json={}).json()['state'],'running')
        self.assertFalse(jobs.heartbeat(job['id'],claimed['attempt_id']))  # the worker is told to stop and then reports it
        self.assertEqual(jobs.finish(job['id'],claimed['attempt_id'],{'requests_dispatched':2},error='agent_internal')['state'],'cancelled')

    def test_stopping_an_already_exited_process_group_does_not_raise(self):
        from services.visual import worker
        process=Mock();process.pid=999999
        with patch.object(worker.os,'killpg',side_effect=PermissionError(1,'Operation not permitted')):
            worker._stop(process)
        process.wait.assert_called()

    def test_agent_failure_counts_answered_turns_from_the_transcript(self):
        # A run that crashed before writing result.json, with a final request that never got a response.
        def write(output):
            (output/'workspace').mkdir()
            lines=[{'type':'start'}]+[{'type':'turn','turn':i} for i in (1,2,3,4)]+[{'type':'provider_error','turn':5}]
            (output/'workspace'/'transcript.jsonl').write_text(''.join(json.dumps(l,separators=(',',':'))+'\n' for l in lines))
            (output/'result.json').write_text(json.dumps({'status':'failed','reason':'provider_request: HTTP 400: context too long','model':'deepseek-flash-thinking','turns':5,
                'usage':{'inputTokens':9,'outputTokens':9,'cachedInputTokens':0},'requests_dispatched':5}))
        _,done,_,_=self.run_agent_job(write)
        self.assertEqual(done['state'],'failed')
        self.assertIn('模型服务拒绝了请求格式',done['error'])
        self.assertEqual(done['result']['requests_dispatched'],4)

    def test_agent_run_that_stops_fails_honestly_and_reports_paid_turns(self):
        def write(output):
            (output/'workspace').mkdir()
            (output/'workspace'/'transcript.jsonl').write_text(''.join(json.dumps({'type':'turn','turn':i},separators=(',',':'))+'\n' for i in range(1,26)))
            (output/'result.json').write_text(json.dumps({'status':'stopped','reason':'budget_turns','model':'deepseek-flash-thinking','turns':25,'requests_dispatched':25,
                'usage':{'inputTokens':1,'outputTokens':1,'cachedInputTokens':0}}))
        _,done,_,_=self.run_agent_job(write)
        self.assertEqual(done['state'],'failed')
        self.assertIn('Agent 未在轮数上限内完成',done['error'])
        self.assertEqual(done['result']['requests_dispatched'],25)

    def test_agent_rejected_key_says_so_and_counts_no_paid_turn(self):
        def write(output):
            (output/'result.json').write_text(json.dumps({'status':'stopped','reason':'provider_auth','model':'deepseek-flash-thinking','turns':1,'requests_dispatched':1,
                'usage':{'inputTokens':0,'outputTokens':0,'cachedInputTokens':0}}))
        _,done,_,_=self.run_agent_job(write)
        self.assertEqual(done['state'],'failed')
        self.assertIn('模型服务拒绝请求',done['error'])
        self.assertEqual(done['result']['requests_dispatched'],0)

    def test_agent_result_claiming_success_without_video_is_rejected(self):
        def write(output):
            (output/'source.txt').write_text('x')
            (output/'result.json').write_text(json.dumps({'status':'passed','model':'deepseek-flash-thinking','turns':3,'requests_dispatched':3,
                'usage':{'inputTokens':1,'outputTokens':1,'cachedInputTokens':0},'sha256':'c'*64,'finish_by':'model','frames':[],'video':'video.mp4','srt':'video.srt'}))
        _,done,_,_=self.run_agent_job(write)
        self.assertEqual(done['state'],'failed')

if __name__=='__main__':unittest.main()


@unittest.skipUnless(os.environ.get('TEST_DATABASE_URL'),'Requires disposable PostgreSQL')
class ActivityApiTests(unittest.TestCase):
    """The task tray and the usage page, with VisualApiTests' account and course."""
    setUp=VisualApiTests.setUp
    def test_tasks_list_running_and_recent_work_and_usage_adds_up(self):
        from types import SimpleNamespace
        from services.accounts.model_settings import LLM
        from services.workflow import usage_log
        from services.visual.costs import PRICE_KEYS
        me=self.client.get('/api/auth/me').json()['id']
        scene=self.client.get('/api/projects/'+self.pid).json()['scenes'][0]
        with self.store.connection() as conn:
            conn.execute("""INSERT INTO jobs(id,project_id,scene_id,kind,base_revision,input_hash,input,state,started_at)
                VALUES (%s,%s,%s,'voice',1,%s,%s,'running',now())""",[uuid.uuid4(),self.pid,scene['id'],uuid.uuid4().hex*2,Jsonb({'scene':scene['scene']})])
            conn.execute("""INSERT INTO jobs(id,project_id,scene_id,kind,base_revision,input_hash,input,state,started_at,ended_at)
                VALUES (%s,%s,%s,'voice',1,%s,%s,'succeeded',now(),now())""",[uuid.uuid4(),self.pid,scene['id'],uuid.uuid4().hex*2,Jsonb({'scene':scene['scene']})])
            queued=uuid.uuid4()
            conn.execute("""INSERT INTO breakdowns(id,owner_id,state,source) VALUES (%s,%s,'queued',%s)""",[queued,me,Jsonb({'kind':'text','title':'对标','platform':'粘贴'})])
        def forget():
            with self.store.connection() as conn:conn.execute('DELETE FROM breakdowns WHERE id=%s',[queued])
        self.addCleanup(forget)  # other tests run the breakdown queue
        listed=self.client.get('/api/tasks').json()
        self.assertEqual(listed['active'],2)
        labels={(t['label'],t['state']) for t in listed['tasks']}
        self.assertIn(('配音 · 第 1 章','running'),labels);self.assertIn(('配音 · 第 1 章','succeeded'),labels);self.assertIn(('拆解对标','queued'),labels)
        self.assertEqual(next(t for t in listed['tasks'] if t['kind']=='breakdown')['href'],'/studio?tab=breakdowns')
        # Content calls are counted per account; the server model is priced only with configured prices.
        reply=lambda i,c,o:SimpleNamespace(json=lambda:{'usage':{'prompt_tokens':i,'prompt_cache_hit_tokens':c,'completion_tokens':o}})
        server=LLM('https://api.deepseek.com','sk','deepseek-flash','env',None);own=LLM('https://x.example','sk','m','account','v')
        usage_log.record(server,'studio_topics',reply(1000,200,500),me)
        usage_log.record(server,'studio_topics',reply(3000,0,1500),me)
        token=usage_log.request_scope.set({'user_id':me})
        try:usage_log.record(own,'manuscript',reply(10,0,10))   # no user_id: taken from the request scope
        finally:usage_log.request_scope.reset(token)
        used=self.client.get('/api/usage').json()
        self.assertEqual(used['today']['content']['server'],{'input':4000,'cached_input':200,'output':2000,'calls':2,'cny':None})
        self.assertEqual(used['today']['content']['own_model']['calls'],1)
        self.assertGreater(used['today']['voice']['characters'],0);self.assertIsNone(used['today']['total_cny'])
        estimate=self.client.get('/api/usage/estimate?kinds=studio_topics,studio_frames').json()
        self.assertEqual((estimate['samples'],estimate['tokens'],estimate['cny']),(2,3000,None))
        with patch.dict(os.environ,{name:'1' for name in PRICE_KEYS.values()}):
            self.assertEqual(self.client.get('/api/usage/estimate?kinds=studio_topics').json()['cny'],0.003)
            self.assertIsNotNone(self.client.get('/api/usage').json()['month']['total_cny'])
        self.assertEqual(self.client.get('/api/usage/estimate?kinds=').status_code,422)


@unittest.skipUnless(os.environ.get('TEST_DATABASE_URL'),'Requires disposable PostgreSQL')
class TopicFirstApiTests(unittest.TestCase):
    """热点墙 → 灵感篮 → 发散 → 定下选题 → 建课 (VisualApiTests' account)."""
    setUp=VisualApiTests.setUp

    def item(self,n):
        from services.studio.hotwall import _item
        return _item('github',f'org/repo{n}',f'https://github.com/org/repo{n}',summary=f'第 {n} 个项目',metrics='★ 1000',heat=1000-n)

    def test_hot_columns_are_cached_refreshes_are_capped_and_used_items_are_marked(self):
        from services.studio import hotwall
        with self.store.connection() as conn:conn.execute('DELETE FROM trend_cache');conn.execute('DELETE FROM trend_refreshes')
        got={'status':'ok','via':'api','items':[self.item(1),self.item(2)],'message':''}
        with patch.object(hotwall,'fetch',return_value=got) as fetched:
            first=self.client.get('/api/studio/hot?source=github&category=ai&window=week').json()
            again=self.client.get('/api/studio/hot?source=github&category=ai&window=week').json()
            self.assertEqual(fetched.call_count,1)                      # the second read is the cache
            self.client.get('/api/studio/hot?source=github&category=ai&window=week&force=true')
            self.assertEqual(fetched.call_count,2)
        self.assertEqual(([i['title'] for i in first['items']],first['label'],again['status']),(['org/repo1','org/repo2'],'GitHub','ok'))
        self.assertEqual(self.client.get('/api/studio/hot?source=weibo').status_code,422)
        # A paid search column is not fetched on its own: not loaded until asked, then counted as a search call.
        searched={'status':'ok','via':'search','items':[self.item(5)],'message':'检索结果，不是实时热榜'}
        with patch.object(hotwall,'fetch',return_value=searched) as fetched,patch.dict(os.environ,{'TAVILY_API_KEY':'k','YOUTUBE_API_KEY':''}):
            idle=self.client.get('/api/studio/hot?source=x&category=ai&window=week').json()
            self.assertEqual((idle['status'],fetched.call_count),('not_loaded',0))
            self.assertEqual(self.client.get('/api/studio/hot?source=x&category=ai&window=week&load=true').json()['status'],'ok')
            self.assertEqual(fetched.call_count,1)
            with self.store.connection() as conn:conn.execute("UPDATE trend_cache SET fetched_at=now()-interval '3 hours' WHERE source='x'")
            stale=self.client.get('/api/studio/hot?source=x&category=ai&window=week').json()
            self.assertEqual((stale['stale'],len(stale['items']),fetched.call_count),(True,1,1))   # the old cache, marked stale, no new search
        self.assertEqual(self.client.get('/api/usage').json()['today']['searches'],1)
        meta=self.client.get('/api/studio/hot/meta').json()
        self.assertEqual([s['id'] for s in meta['sources'] if s['main']],['x','douyin','github','youtube'])
        self.assertEqual((meta['categories'][0]['id'],meta['refreshes_left']),('ai',10))
        for _ in range(10):self.assertEqual(self.client.post('/api/studio/hot/refresh',json={}).status_code,200)
        self.assertEqual(self.client.post('/api/studio/hot/refresh',json={}).json()['code'],'rate_limit')
        # A hot item behind a chosen topic shows as used.
        self.client.post('/api/studio/basket',json={'item':first['items'][0]})
        self.client.post('/api/studio/chosen',json={'origin':'manual','title':'自己想的选题','item_ids':[first['items'][0]['id']]})
        marked=self.client.get('/api/studio/hot?source=github&category=ai&window=week').json()['items']
        self.assertEqual([i['used'] for i in marked],[True,False])

    def test_basket_ideas_chosen_topic_and_the_course_it_starts(self):
        from services.studio import chosen as ch
        from services.tests.test_topics import reply as cards
        self.client.post('/api/studio/basket/*/remove',json={})
        for n in range(8):self.assertEqual(self.client.post('/api/studio/basket',json={'item':self.item(n)}).status_code,200)
        self.assertEqual(self.client.post('/api/studio/basket',json={'item':self.item(9)}).json()['code'],'validation')   # 8 at most
        self.assertEqual(self.client.post('/api/studio/basket',json={'item':{**self.item(9),'url':'http://x'}}).status_code,422)
        basket=self.client.post('/api/studio/basket/'+self.item(7)['id']+'/remove',json={}).json()
        self.assertEqual(len(basket['items']),7)
        # Diverging from two basket items in the background: queued here, made by the runner; notes and the idea are directions.
        from services.studio.chosen import IdeaJobs
        jobs=IdeaJobs(self.store)
        with self.store.connection() as conn:conn.execute("UPDATE idea_jobs SET state='failed' WHERE state IN ('queued','running')")
        ids=[self.item(0)['id'],self.item(1)['id']]
        self.assertEqual(self.client.post('/api/studio/basket/'+ids[0]+'/note',json={'note':'这个项目星数涨得快'}).json()['items'][0]['note'],'这个项目星数涨得快')
        made=cards(4)
        job=self.client.post('/api/studio/ideas',json={'item_ids':ids,'label':'AI','hint':'讲给新手，做对比'})
        self.assertEqual((job.status_code,job.json()['state']),(202,'queued'),job.text);job=job.json()
        self.assertEqual(self.client.post('/api/studio/ideas',json={'item_ids':ids}).json()['code'],'conflict')   # one at a time
        with patch.object(ch,'generate',return_value=made) as run:
            self.assertEqual(jobs.process_next(lambda owner:None),job['id'])
        self.assertEqual(run.call_args.kwargs['count'],(4,6));self.assertTrue(run.call_args.kwargs['picked'])
        self.assertEqual([e['source']['url'] for e in run.call_args.args[3]],['https://github.com/org/repo0','https://github.com/org/repo1'])
        extra=run.call_args.kwargs['extra']
        self.assertIn('讲给新手，做对比',extra[0]);self.assertIn('E1：这个项目星数涨得快',extra[1])
        self.assertNotIn('星数涨得快',json.dumps(run.call_args.args[3],ensure_ascii=False))     # notes are not evidence
        done=self.client.get('/api/studio/ideas/'+job['id']).json()
        self.assertEqual(done['state'],'succeeded')
        feed=self.client.get('/api/studio/feeds/'+done['feed_id']).json()
        self.assertEqual((feed['trigger'],len(feed['sources'])),('basket',2))
        self.assertNotIn('note',feed['sources'][0])
        self.assertEqual(self.client.get('/api/studio/ideas/latest').json()['job']['id'],job['id'])
        self.assertIn('发散选题',[t['label'] for t in self.client.get('/api/tasks').json()['tasks']])
        single=dict(made,cards=made['cards'][:3])
        one=self.client.post('/api/studio/ideas',json={'item':self.item(3)}).json()
        with patch.object(ch,'generate',return_value=single) as run:jobs.process_next(lambda owner:None)
        self.assertEqual(run.call_args.kwargs['count'],(3,3))
        one=self.client.get('/api/studio/feeds/'+self.client.get('/api/studio/ideas/'+one['id']).json()['feed_id']).json()
        self.assertEqual(one['trigger'],'single')
        # A failing run reads plainly; a run that died is failed after a while.
        failing=self.client.post('/api/studio/ideas',json={'item':self.item(4)}).json()
        from services.workflow.providers import ProviderError
        with patch.object(ch,'generate',side_effect=ProviderError('studio_ideas','invalid_response','x')):jobs.process_next(lambda owner:None)
        self.assertIn('选题卡不合格',self.client.get('/api/studio/ideas/'+failing['id']).json()['error'])
        stuck=self.client.post('/api/studio/ideas',json={'item':self.item(5)}).json()
        with self.store.connection() as conn:conn.execute("UPDATE idea_jobs SET state='running',started_at=now()-interval '1 hour' WHERE id=%s",[stuck['id']])
        jobs.process_next(lambda owner:None)
        self.assertIn('超时',self.client.get('/api/studio/ideas/'+stuck['id']).json()['error'])
        me=self.client.get('/api/auth/me').json()['id']
        self.assertEqual(jobs.studio.ideas_left(me),20-4)            # four divergences queued today, failed ones included
        # Batches and starred cards across them; starring answers with the same batch.
        listed=self.client.get('/api/studio/feeds').json()['feeds']
        self.assertEqual(listed[0]['id'],one['id']);self.assertIn(feed['id'],[f['id'] for f in listed])
        starred=self.client.post('/api/studio/topics/'+feed['id']+'/star',json={'index':1,'starred':True}).json()
        self.assertEqual((starred['id'],starred['cards'][1]['starred']),(feed['id'],True))
        self.assertEqual([(c['feed_id'],c['index']) for c in self.client.get('/api/studio/starred').json()['cards']][:1],[(feed['id'],1)])
        # Choosing a card: its research brief, notes and the hot items behind it.
        topic=self.client.post('/api/studio/chosen',json={'origin':'card','feed_id':feed['id'],'index':0})
        self.assertEqual(topic.status_code,201,topic.text);topic=topic.json()
        self.assertEqual((topic['origin'],topic['title'],len(topic['research']['facts'])>0),('card',made['cards'][0]['title'],True))
        self.assertEqual((topic['plan']['title'],topic['plan']['structure'],len(topic['plan']['chapters'])),(made['cards'][0]['title'],'problem',4))  # no hints: defaults
        self.assertTrue(all(s['url'].startswith('https://github.com/org/repo') for s in topic['sources']))
        self.assertEqual(self.client.post('/api/studio/chosen',json={'origin':'card','feed_id':feed['id'],'index':9}).status_code,404)
        article=self.client.post('/api/studio/chosen',json={'origin':'article','title':'','text':'第一行就是标题\n'+'正文'*30}).json()
        self.assertEqual((article['title'],article['article']['length']>20),('第一行就是标题',True))
        self.assertIn('正文',self.client.get('/api/studio/chosen/'+article['id']+'?article=true').json()['article']['text'])
        self.assertEqual(self.client.post('/api/studio/chosen',json={'origin':'manual','title':''}).status_code,422)
        # The course starts from the chosen topic and points back at it.
        project=self.client.post('/api/projects',json={'title':topic['title'],'source_text':'先讲问题。再讲办法。','topic_id':topic['id']})
        self.assertEqual(project.status_code,201,project.text)
        self.assertEqual(project.json()['config']['topic'],{'id':topic['id'],'title':topic['title'],'origin':'card'})
        listed=self.client.get('/api/studio/chosen').json()['topics']
        mine=next(t for t in listed if t['id']==topic['id'])
        self.assertEqual((mine['project_id'],mine['project_title']),(project.json()['id'],topic['title']))
        self.assertEqual(self.client.post('/api/projects',json={'title':'x','source_text':'一句。','topic_id':str(uuid.uuid4())}).status_code,404)
        # Searching, archiving (and back) and deleting chosen topics; a formula carried across pages.
        self.assertEqual([t['id'] for t in self.client.get('/api/studio/chosen?q=第一行').json()['topics']],[article['id']])
        self.assertTrue(self.client.post('/api/studio/chosen/'+article['id']+'/archive',json={'archived':True}).json()['archived'])
        self.assertNotIn(article['id'],[t['id'] for t in self.client.get('/api/studio/chosen').json()['topics']])
        self.assertIn(article['id'],[t['id'] for t in self.client.get('/api/studio/chosen?archived=true').json()['topics']])
        self.assertEqual(self.client.post('/api/studio/chosen/'+article['id']+'/delete',json={}).json(),{'deleted':article['id']})
        self.assertEqual(self.client.get('/api/studio/chosen/'+article['id']).status_code,404)
        from services.tests.test_breakdowns import formula
        self.assertEqual(self.client.post('/api/studio/formula/carry',json={'formula':formula()}).json()['formula']['name'],'误区反转三段式')
        self.assertEqual(self.client.get('/api/studio/formula/carry').json()['formula']['name'],'误区反转三段式')
        self.assertEqual(self.client.post('/api/studio/formula/carry',json={'formula':{'name':'x'}}).status_code,422)
        self.assertIsNone(self.client.post('/api/studio/formula/carry',json={'formula':None}).json()['formula'])
        self.client.post('/api/studio/basket/*/remove',json={})
