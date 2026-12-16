"""模版与版式 through the API: the template library, a video made from a template, the layout plan (filled by a model,
edited by hand), free layout and text-edit renders, and the pipeline in layout mode."""
import hashlib
import json
import os
from pathlib import Path
import unittest
import uuid
from unittest.mock import Mock, patch

from services.tests import test_visual_api as base  # a module import: its test class is not collected again here

LAYOUT_SOURCE = 'import React from "react";\ntype C={title:string};\nconst content: C = {"title": "旧标题"};\nexport default function Scene(){return null;}'


def passed(output, source, model='layout', content=None):
    """What scene-layout-job.ts leaves for a scene that passed the gates."""
    (output/'source.txt').write_text(source);(output/'video.mp4').write_bytes(b'mp4');(output/'video.srt').write_text('1\n')
    (output/'stills').mkdir();(output/'stills'/'frame-30.png').write_bytes(b'png')
    (output/'result.json').write_text(json.dumps({'status':'passed','model':model,'turns':0,'requests_dispatched':0,
        'usage':{'inputTokens':0,'outputTokens':0,'cachedInputTokens':0},'sha256':hashlib.sha256(source.encode()).hexdigest(),'finish_by':'harness',
        'frames':['stills/frame-30.png'],'video':'video.mp4','srt':'video.srt','retimable':False,**({'content':content} if content else {})}))


@unittest.skipUnless(os.environ.get('TEST_DATABASE_URL'),'Requires disposable PostgreSQL')
class TemplateApiTests(unittest.TestCase):
    setUp=base.VisualApiTests.setUp
    ready_scene=base.VisualApiTests.ready_scene

    def run_worker(self, write):
        """Runs the next queued visual job with a fake child that writes its output; returns (job, command input, argv, env)."""
        from services.visual import worker
        seen={}
        def launcher(command,**options):
            seen.update(argv=command,env=options['env'],input=json.loads(Path(command[-2]).read_text()))
            output=Path(command[-1]);output.mkdir();write(output)
            process=Mock();process.poll.return_value=0;process.returncode=0
            return process
        root=self.store.public.resolve()/'visual'
        with patch.dict(os.environ,{'DEEPSEEK_API_KEY':'sk-test'}),patch.object(worker,'WORK_ROOT',root),patch.object(worker,'_stop'):
            done=worker.run_once(self.client.app.state.visual,launcher=launcher)
        return done,seen

    def test_the_library_lists_built_in_templates_with_previews_and_layouts(self):
        library=self.client.get('/api/templates').json()
        self.assertGreaterEqual(len(library['templates']),12)
        self.assertGreaterEqual(len(library['layouts']),16)
        myths=next(t for t in library['templates'] if t['id']=='three-myths')
        self.assertTrue(myths['builtin']);self.assertEqual(len(myths['layouts']),len(myths['formula']['steps']))
        self.assertTrue(myths['previews'])
        image=self.client.get(myths['previews'][0])
        self.assertEqual((image.status_code,image.headers['content-type']),(200,'image/jpeg'))
        for bad in ['/api/templates/three-myths/preview/..%2Ftemplate.json','/api/templates/three-myths/preview/99.jpg','/api/templates/nope/preview/01.jpg']:
            self.assertEqual(self.client.get(bad).status_code,404,bad)
        full=self.client.get('/api/templates/three-myths').json()
        self.assertEqual(len(full['example']['chapters']),len(full['layouts']))
        self.assertEqual(self.client.get('/api/templates/'+str(uuid.uuid4())).status_code,404)

    def test_a_formula_is_saved_as_an_own_template_that_everyone_sees_and_only_its_owner_deletes(self):
        from services.tests.test_breakdowns import formula
        saved=self.client.post('/api/templates',json={'formula':formula(),'name':'我的结构','categories':['AI','乱写']})
        self.assertEqual(saved.status_code,201,saved.text);saved=saved.json()
        self.assertFalse(saved['builtin']);self.assertEqual(saved['categories'],['AI'])
        self.assertEqual(len(saved['layouts']),len(saved['formula']['steps']))  # each step gets its role's usual layouts
        self.assertEqual(self.client.post('/api/templates',json={'formula':{'name':'x','steps':[]}}).status_code,422)
        self.assertEqual([t['id'] for t in self.client.get('/api/templates').json()['own']],[saved['id']])
        self.client.post('/api/auth/register',json={'username':'other_'+uuid.uuid4().hex[:16],'password':'test-password-2026'})
        # The library is shared: another account sees it (with its creator) and can use it, but cannot delete it.
        listed=self.client.get('/api/templates').json()
        self.assertEqual(listed['own'],[])
        self.assertIn(saved['id'],[t['id'] for t in listed['shared'] if t['creator'] and not t['mine']])
        self.assertEqual(self.client.get('/api/templates/'+saved['id']).status_code,200)
        self.assertEqual(self.client.post('/api/templates/'+saved['id']+'/delete',json={}).status_code,403)

    def test_a_video_made_from_a_template_keeps_a_snapshot_and_its_theme(self):
        made=self.client.post('/api/projects',json={'title':'模版视频','source_text':'第一句。第二句。','template_id':'one-number'})
        self.assertEqual(made.status_code,201,made.text);made=made.json()
        self.assertEqual(made['config']['template']['id'],'one-number')
        self.assertEqual(made['theme_id'],'warm-keynote')  # the template's theme unless one is chosen
        chosen=self.client.post('/api/projects',json={'title':'t','source_text':'一句。','template_id':'one-number','theme_id':'blueprint'}).json()
        self.assertEqual(chosen['theme_id'],'blueprint')
        self.assertEqual(self.client.post('/api/projects',json={'title':'t','source_text':'一句。','template_id':'nope'}).status_code,404)
        plan=self.client.get('/api/projects/'+made['id']+'/visual/layouts').json()
        self.assertEqual(plan['template']['id'],'one-number')
        self.assertEqual(plan['template']['steps'][0],'钩子')

    def test_a_theme_the_person_picked_survives_templates_and_a_suggested_one_does_not(self):
        apply=lambda p,t:self.client.post(f"/api/projects/{p['id']}/template",json={'expected_revision':p['revision'],'template_id':t,'theme':True}).json()
        # 首页「自动」: a suggestion only, so the template's own theme replaces it.
        auto=self.client.post('/api/projects',json={'title':'a','source_text':'一句。','theme_id':'paper-press'}).json()
        self.assertNotIn('theme_chosen',auto['config'])
        self.assertEqual(apply(auto,'three-myths')['theme_id'],'blueprint')
        # Picked by the person: the template keeps it.
        picked=self.client.post('/api/projects',json={'title':'b','source_text':'一句。','theme_id':'paper-press','theme_chosen':True}).json()
        self.assertTrue(picked['config']['theme_chosen'])
        kept=apply(picked,'three-myths');self.assertEqual((kept['theme_id'],kept['config']['template']['id']),('paper-press','three-myths'))
        # Changing it on the page picks it too; the same theme again still locks it.
        changed=self.client.patch(f"/api/projects/{auto['id']}/theme",json={'expected_revision':auto['revision']+1,'theme_id':'blueprint'}).json()
        self.assertTrue(changed['config']['theme_chosen'])
        self.assertEqual(apply(changed,'one-number')['theme_id'],'blueprint')

    def test_the_layout_plan_is_filled_by_one_checked_model_call_and_edited_by_hand(self):
        from services.workflow import llm_client
        project=self.client.get('/api/projects/'+self.pid).json()
        scene=project['scenes'][0]['id']
        self.assertEqual(self.client.post(self.path+'/layouts/fill',json={'confirmed':False}).status_code,422)
        replies=iter([{'chapters':[{'chapter':1,'layout':'title-card','content':{'title':'字'*40}}]},   # too long: asked again
                      {'chapters':[{'chapter':1,'layout':'title-card','content':{'title':'先读代码','subtitle':'再改 https://x.y'}}]}])
        def chat(llm,client,body,**kw):
            return {'finish_reason':'stop','message':{'content':json.dumps(next(replies),ensure_ascii=False)}}
        with patch.object(llm_client,'chat',side_effect=chat) as called:
            filled=self.client.post(self.path+'/layouts/fill',json={'confirmed':True})
        self.assertEqual(filled.status_code,200,filled.text);filled=filled.json()
        self.assertEqual(called.call_count,2)
        self.assertIn('title-card',called.call_args_list[0].args[2]['messages'][1]['content'])  # the catalog is in the prompt
        entry=filled['chapters'][0]
        self.assertEqual((entry['scene_id'],entry['layout'],entry['stale']),(scene,'title-card',False))
        self.assertEqual(entry['content']['subtitle'],'再改 https：//x.y')  # links defused
        self.assertEqual(self.client.get('/api/projects/'+self.pid).json()['revision'],project['revision'])  # not a content change
        url=self.path+'/layouts/chapters/'+scene
        self.assertEqual(self.client.post(url,json={'layout':'quote','content':{'quote':'x'*60}}).status_code,422)
        changed=self.client.post(url,json={'layout':'quote','content':{'quote':'少即是多'}}).json()
        self.assertEqual(changed['chapters'][0]['layout'],'quote')
        # The narration changes: the entry is kept but marked stale.
        self.client.patch(self.path+'/chapters/'+scene,json={'expected_revision':project['revision'],'narration':'完全不同的一句话。'})
        self.assertTrue(self.client.get(self.path+'/layouts').json()['chapters'][0]['stale'])

    def test_a_layout_version_renders_free_and_its_words_can_be_edited_without_a_model(self):
        project,row,_=self.ready_scene()
        body={'scene_id':row['id'],'expected_revision':project['revision']}
        self.assertEqual(self.client.post(self.path+'/layout',json=body).status_code,409)  # no plan entry yet
        self.assertEqual(self.client.post(self.path+'/layout',json={**body,'layout':'title-card','content':{'title':''}}).status_code,422)
        job=self.client.post(self.path+'/layout',json={**body,'layout':'title-card','content':{'title':'先读代码'}})
        self.assertEqual(job.status_code,202,job.text);job=job.json()
        self.assertEqual((job['kind'],job['input_summary']['source'],job['input_summary']['layout_id']),('agent','layout','title-card'))
        self.assertNotIn('llm',job['input_summary'])
        done,seen=self.run_worker(lambda out:passed(out,LAYOUT_SOURCE,content={'title':'先读代码'}))
        self.assertEqual(done['state'],'succeeded',done.get('error'))
        self.assertTrue(seen['argv'][-3].endswith('scene-layout-job.ts'))
        self.assertNotIn('DEEPSEEK_API_KEY',seen['env'])  # no model, no key
        self.assertEqual(seen['input']['layout'],{'id':'title-card','content':{'title':'先读代码'}})
        self.assertEqual(done['result']['content'],{'title':'先读代码'})
        # Edit the words of the layout version: a new layout job with the new content.
        url=self.path+'/'+job['id']+'/text'
        self.assertEqual(self.client.post(url,json={'expected_revision':project['revision'],'content':{'title':'x'*19}}).status_code,422)
        edited=self.client.post(url,json={'expected_revision':project['revision'],'content':{'title':'先读懂代码'}})
        self.assertEqual(edited.status_code,202,edited.text)
        self.assertEqual(edited.json()['input_summary']['source'],'layout')
        # A version that failed the gates (text did not fit) says why and costs nothing.
        def failed(output):
            (output/'result.json').write_text(json.dumps({'status':'stopped','reason':'layout_gates','model':'layout','turns':0,'requests_dispatched':0,
                'usage':{'inputTokens':0,'outputTokens':0,'cachedInputTokens':0},'failed':[{'gate':'audit','detail':'label-out-of-bounds title'}]}))
        done,_=self.run_worker(failed)
        self.assertEqual((done['state'],done['error_code']),('failed','agent_layout_gates'))
        self.assertIn('文字太长',done['error'])
        self.assertEqual(done['result']['failed'][0]['gate'],'audit')

    def test_an_agent_scene_with_a_content_literal_gets_its_words_edited_in_place(self):
        project,row,_=self.ready_scene()
        agent=self.client.post(self.path+'/agent',json={'scene_id':row['id'],'expected_revision':project['revision'],'confirmed':True,'max_turns':25}).json()
        def write(output):
            passed(output,LAYOUT_SOURCE,model='deepseek-flash-thinking',content={'title':'旧标题'})
            result=json.loads((output/'result.json').read_text())
            result.update(turns=3,requests_dispatched=3,finish_by='model',usage={'inputTokens':1,'outputTokens':1,'cachedInputTokens':0})
            (output/'result.json').write_text(json.dumps(result))
        done,_=self.run_worker(write)
        self.assertEqual(done['state'],'succeeded',done.get('error'))
        url=self.path+'/'+agent['id']+'/text'
        for bad in [{'title':'旧标题'},{'title':1},{'title':'新','extra':'x'},{'title':'x'*201}]:
            self.assertEqual(self.client.post(url,json={'expected_revision':project['revision'],'content':bad}).status_code,422,bad)
        edit=self.client.post(url,json={'expected_revision':project['revision'],'content':{'title':'新标题'}})
        self.assertEqual(edit.status_code,202,edit.text);edit=edit.json()
        self.assertEqual((edit['input_summary']['source'],edit['input_summary']['edit_of']),('edit',agent['id']))
        done,seen=self.run_worker(lambda out:passed(out,LAYOUT_SOURCE.replace('旧标题','新标题'),model='edit',content={'title':'新标题'}))
        self.assertEqual(done['state'],'succeeded',done.get('error'))
        self.assertEqual(seen['input']['edit']['content'],{'title':'新标题'})
        self.assertEqual(Path(seen['input']['edit']['source_file']).read_text(),LAYOUT_SOURCE)
        # A version without a content literal cannot be edited this way.
        with self.store.connection() as conn:
            conn.execute("UPDATE jobs SET result=result-'content' WHERE id=%s",[agent['id']])
        self.assertEqual(self.client.post(url,json={'expected_revision':project['revision'],'content':{'title':'再改'}}).status_code,409)

    def test_the_pipeline_in_layout_mode_draws_each_chapter_from_the_plan(self):
        from services.visual.autopilot import Autopilot
        from services.visual import layout_fill
        project,row,_=self.ready_scene()
        body={'expected_revision':project['revision'],'confirmed':True,'mode':'layout'}
        self.assertEqual(self.client.post(self.path+'/autopilot',json=body).status_code,409)  # no plan yet
        layout_fill.set_chapter(self.store,self.pid,row['id'],'title-card',{'title':'先读代码'})
        started=self.client.post(self.path+'/autopilot',json=body)
        self.assertEqual(started.status_code,200,started.text)
        self.assertEqual(started.json()['autopilot']['mode'],'layout')
        kind,job_id=Autopilot(self.store).advance()[0]
        self.assertEqual(kind,'layout')
        job=self.client.app.state.visual.get_raw(self.pid,job_id)
        self.assertEqual((job['input']['model'],job['input']['layout']['id']),('layout','title-card'))
        # Rendering every voiced chapter from the plan at once.
        self.client.app.state.visual.cancel(self.pid,job_id)
        rendered=self.client.post(self.path+'/layouts/render',json={'expected_revision':project['revision']}).json()
        self.assertEqual((len(rendered['submitted']),rendered['skipped']),(1,[]))
