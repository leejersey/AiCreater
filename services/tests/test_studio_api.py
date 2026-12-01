"""选题 and 对标拆解 through the API: hot wall, basket, divergence jobs, topic cards, chosen topics, breakdowns and formulas."""
from contextlib import ExitStack
import json
import os
import tempfile
import unittest
import uuid
from unittest.mock import Mock, patch

from psycopg.types.json import Jsonb

from services.projects.store import StoreError
from services.tests import test_visual_api as base  # a module import: its test class is not collected again here


@unittest.skipUnless(os.environ.get('TEST_DATABASE_URL'),'Requires disposable PostgreSQL')
class StudioApiTests(unittest.TestCase):
    """Breakdowns, formulas and the daily feed (VisualApiTests' account and course)."""
    setUp=base.VisualApiTests.setUp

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
            with patch('services.accounts.model_settings.resolve_llm',return_value=None),patch.object(bd,'call_json',return_value=bd.check_formula(formula())) as run:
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
        feeds=self.client.app.state.topics
        me=self.client.get('/api/auth/me').json()['id']
        with patch.object(topics,'collect',return_value=evidence),patch.object(topics,'generate',return_value=result) as made:
            with self.assertRaises(StoreError):feeds.refresh(me,None,Mock())                  # no keywords yet
            for bad in [{'keywords':[]},{'keywords':['x'*21]},{'keywords':['a'],'daily_auto':'yes'}]:
                self.assertEqual(self.client.post('/api/studio/profile',json=bad).status_code,422)
            self.assertEqual(self.client.post('/api/studio/profile',json={'keywords':['RAG','Agent'],'daily_auto':True}).json(),{'keywords':['RAG','Agent'],'daily_auto':True})
            feed=feeds.refresh(me,None,Mock(),persona={'name':'老李'})
            self.assertEqual((len(feed['cards']),feed['trigger'],feed['keywords'],feed['skill']['name']),(5,'daily',['RAG','Agent'],'daily-topics'))
            self.assertEqual(made.call_args.args[2:4],(['RAG','Agent'],evidence));self.assertEqual(made.call_args.args[4],{'name':'老李'})
            self.assertEqual(self.client.get('/api/studio/feeds').json()['feeds'][0]['id'],feed['id'])
            starred=self.client.post('/api/studio/topics/'+feed['id']+'/star',json={'index':0,'starred':True}).json()
            self.assertTrue(starred['cards'][0]['starred']);self.assertTrue(self.client.get('/api/studio/feeds/'+feed['id']).json()['cards'][0]['starred'])
            self.assertEqual(self.client.post('/api/studio/topics/'+str(uuid.uuid4())+'/star',json={'index':0,'starred':True}).status_code,404)
            with patch.object(topics,'collect',return_value=evidence[:2]):
                with self.assertRaises(StoreError) as few:feeds.refresh(me,None,Mock())
                self.assertEqual(few.exception.code,'not_ready')
            with self.store.connection() as conn:conn.execute('DELETE FROM topic_feeds WHERE id=%s',[feed['id']])
            # The runner's daily step: once a day for accounts that turned it on, after 7:00.
            feeds=self.client.app.state.topics
            topics._attempts.clear();topics._last_check[0]=None
            self.assertEqual(feeds.daily(lambda owner:None,now=datetime.combine(date.today(),datetime.min.time()).replace(hour=6)),[])
            first=feeds.daily(lambda owner:None,now=datetime.combine(date.today(),datetime.min.time()).replace(hour=8))
            self.assertEqual(len(first),1)
            topics._attempts.clear();topics._last_check[0]=None
            self.assertEqual(feeds.daily(lambda owner:None,now=datetime.combine(date.today(),datetime.min.time()).replace(hour=9)),[])  # not twice
            self.assertEqual(self.client.get('/api/studio/feeds').json()['feeds'][0]['trigger'],'daily')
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
        self.client.post('/api/auth/logout',json={})
        self.assertEqual(self.client.get('/api/studio/feeds').status_code,401)


@unittest.skipUnless(os.environ.get('TEST_DATABASE_URL'),'Requires disposable PostgreSQL')
class TopicFirstApiTests(unittest.TestCase):
    """热点墙 → 灵感篮 → 发散 → 定下选题 → 建课 (VisualApiTests' account)."""
    setUp=base.VisualApiTests.setUp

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
