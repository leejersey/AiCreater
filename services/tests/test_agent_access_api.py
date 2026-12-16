"""Agents' access through the API and the MCP server: tokens and their allowlist, session tokens limited to one project,
confirmations of paid work, the script / template / custom-scene endpoints, and a real stdio round trip of the MCP server
against a live API."""
import asyncio
import json
import os
import socket
import sys
import threading
import time
import unittest
import uuid
from pathlib import Path
from unittest.mock import Mock, patch

from services.tests import test_visual_api as base  # a module import: its test class is not collected again here

SCRIPT = '''## [a] 开场

### 口播
你让 AI 修测试，它改两行就说完成了。

### 画面素材
提问

### 画面意图
抛出问题

## [b] 原因

### 口播
因为它不能自己跑测试，不知道改对没有。

### 画面素材
循环

### 画面意图
画出循环
'''
SCENE = 'import React from "react";\nexport default function Scene({timing}:{timing:{cues:{start:number}[]}}){return <svg/>;}'


@unittest.skipUnless(os.environ.get('TEST_DATABASE_URL'), 'Requires disposable PostgreSQL')
class AgentAccessTests(unittest.TestCase):
    setUp = base.VisualApiTests.setUp
    ready_scene = base.VisualApiTests.ready_scene

    def token(self, paid=False):
        made = self.client.post('/api/tokens', json={'name': 'codex', 'paid': paid})
        self.assertEqual(made.status_code, 201, made.text)
        return made.json()['token']

    def as_agent(self, token):
        return {'Authorization': 'Bearer ' + token}

    def test_personal_tokens_are_shown_once_listed_and_revoked_and_manage_nothing(self):
        token = self.token()
        self.assertTrue(token.startswith('acr_'))
        listed = self.client.get('/api/tokens').json()['tokens']
        self.assertEqual([t['name'] for t in listed], ['codex']); self.assertNotIn('token', listed[0])
        h = self.as_agent(token)
        self.assertEqual(self.client.get('/api/auth/me', headers=h).status_code, 200)
        self.assertEqual(self.client.get('/api/projects/' + self.pid, headers=h).status_code, 200)
        # A token cannot make tokens, change the account or reach paid routes.
        for method, path, body in [('post', '/api/tokens', {'name': 'x'}), ('get', '/api/tokens', None),
                                   ('post', '/api/auth/password', {'current_password': 'a' * 6, 'new_password': 'b' * 6}),
                                   ('post', f'/api/projects/{self.pid}/visual/agent', {}), ('post', f'/api/projects/{self.pid}/visual/layouts/fill', {'confirmed': True}),
                                   ('post', '/api/manuscripts/publish-kit', {'source_text': 'x'}), ('get', '/api/studio/hot?source=x&load=true', None)]:
            r = getattr(self.client, method)(path, headers=h, **({'json': body} if body is not None else {}))
            self.assertEqual(r.status_code, 403, (path, r.text))
        scene = self.client.get('/api/projects/' + self.pid).json()['scenes'][0]
        self.assertEqual(self.client.post(f'/api/scenes/{scene["id"]}/voice', headers=h, json={'expected_revision': 1}).status_code, 403)
        self.assertEqual(self.client.post(f'/api/projects/{self.pid}/review', headers=h, json={'ai': True}).status_code, 403)
        tid = listed[0]['id']
        self.assertEqual(self.client.post(f'/api/tokens/{tid}/revoke', json={}).status_code, 200)
        self.assertEqual(self.client.get('/api/auth/me', headers=h).status_code, 401)
        self.assertEqual(self.client.get('/api/auth/me', headers={'Authorization': 'Bearer acr_' + 'x' * 43}).status_code, 401)

    def test_a_session_token_reaches_only_its_own_project(self):
        from services.accounts.tokens import Tokens
        user = self.client.get('/api/auth/me').json()['id']
        other = self.client.post('/api/projects', json={'title': '另一个', 'source_text': '别的视频。'}).json()
        h = self.as_agent(Tokens(self.store).create_session(user, self.pid))
        self.assertEqual(self.client.get('/api/projects/' + self.pid, headers=h).status_code, 200)
        self.assertEqual(self.client.get('/api/projects/' + other['id'], headers=h).status_code, 404)
        rev = self.client.get('/api/projects/' + self.pid, headers=h).json()['revision']
        themed = self.client.patch(f'/api/projects/{self.pid}/theme', headers=h, json={'expected_revision': rev, 'theme_id': 'chalk-garden'}).json()
        self.assertEqual((themed['theme_id'], themed['config'].get('theme_chosen')), ('chalk-garden', None))  # an agent only suggests
        rev = themed['revision']
        renamed = self.client.patch(f'/api/projects/{self.pid}/title', headers=h, json={'expected_revision': rev, 'title': '新名字'})
        self.assertEqual(renamed.json().get('title'), '新名字', renamed.text)
        self.assertEqual(self.client.patch(f'/api/projects/{other["id"]}/title', headers=h, json={'expected_revision': 1, 'title': '新名字'}).status_code, 404)
        self.assertEqual(self.client.post(f'/api/scenes/{other["scenes"][0]["id"]}/timing', headers=h, json={'expected_revision': 1}).status_code, 404)
        self.assertEqual(self.client.post('/api/confirmations', headers=h, json={'project_id': other['id'], 'action': 'voice'}).status_code, 404)
        with self.store.connection() as conn: conn.execute("UPDATE api_tokens SET expires_at=now()-interval '1 minute'")
        self.assertEqual(self.client.get('/api/projects/' + self.pid, headers=h).status_code, 401)

    def test_paid_voice_runs_only_after_a_person_confirms_and_only_once(self):
        from services.accounts.tokens import Tokens
        user = self.client.get('/api/auth/me').json()['id']
        session = self.as_agent(Tokens(self.store).create_session(user, self.pid))
        asked = self.client.post('/api/confirmations', headers=session, json={'project_id': self.pid, 'action': 'voice'})
        self.assertEqual(asked.status_code, 201, asked.text); asked = asked.json()
        self.assertEqual((asked['state'], len(asked['params']['scenes'])), ('pending', 1))
        self.assertEqual(asked['estimate']['currency'], 'CNY')
        cid = asked['id']
        self.assertEqual(self.client.post(f'/api/confirmations/{cid}/execute', headers=session, json={}).status_code, 409)  # not confirmed
        self.assertEqual(self.client.post(f'/api/confirmations/{cid}/approve', headers=session, json={}).status_code, 403)  # a session cannot
        self.assertEqual([c['id'] for c in self.client.get(f'/api/projects/{self.pid}/confirmations').json()['confirmations']], [cid])
        self.assertEqual(self.client.post(f'/api/confirmations/{cid}/approve', json={}).json()['state'], 'approved')  # the person, on the page
        done = self.client.post(f'/api/confirmations/{cid}/execute', headers=session, json={})
        self.assertEqual(done.status_code, 200, done.text)
        self.assertEqual(len(done.json()['result']['jobs']), 1); self.assertIn('job_id', done.json()['result']['jobs'][0])
        self.assertEqual(self.client.post(f'/api/confirmations/{cid}/execute', headers=session, json={}).status_code, 409)  # once
        self.assertEqual(self.client.post('/api/confirmations', headers=session, json={'project_id': self.pid, 'action': 'agent'}).status_code, 422)
        # A personal token with paid access may confirm itself (its client asked the person); without it, it may not.
        with self.store.connection() as conn: conn.execute("UPDATE jobs SET state='cancelled' WHERE state IN ('queued','running')")
        plain, paid = self.as_agent(self.token()), self.as_agent(self.token(paid=True))
        with self.store.connection() as conn: conn.execute("UPDATE scenes SET state='needs_voice' WHERE project_id=%s", [self.pid])
        c2 = self.client.post('/api/confirmations', headers=plain, json={'project_id': self.pid, 'action': 'voice'}).json()['id']
        self.assertEqual(self.client.post(f'/api/confirmations/{c2}/approve', headers=plain, json={}).status_code, 403)
        self.assertEqual(self.client.post(f'/api/confirmations/{c2}/approve', headers=paid, json={}).json()['state'], 'approved')
        with self.store.connection() as conn: conn.execute("UPDATE confirmations SET created_at=now()-interval '31 minutes' WHERE id=%s", [c2])
        self.assertEqual(self.client.post(f'/api/confirmations/{c2}/execute', headers=paid, json={}).status_code, 409)  # expired

    def test_an_agent_writes_the_script_applies_a_template_and_draws_a_custom_scene(self):
        h = self.as_agent(self.token())
        p = self.client.get('/api/projects/' + self.pid, headers=h).json()
        bad = self.client.post(f'/api/projects/{self.pid}/script', headers=h, json={'expected_revision': p['revision'], 'markdown': '没有分段'})
        self.assertEqual(bad.status_code, 422)
        done = self.client.post(f'/api/projects/{self.pid}/script', headers=h, json={'expected_revision': p['revision'], 'markdown': SCRIPT})
        self.assertEqual(done.status_code, 200, done.text); done = done.json()
        self.assertEqual([s['scene']['narration']['text'] for s in done['scenes']], ['你让 AI 修测试，它改两行就说完成了。', '因为它不能自己跑测试，不知道改对没有。'])
        self.assertEqual(done['config']['manuscript']['markdown'], SCRIPT)
        t = self.client.post(f'/api/projects/{self.pid}/template', headers=h, json={'expected_revision': done['revision'], 'template_id': 'one-number'}).json()
        self.assertEqual((t['config']['template']['id'], t['theme_id']), ('one-number', 'warm-keynote'))
        kept = self.client.post(f'/api/projects/{self.pid}/template', headers=h, json={'expected_revision': t['revision'], 'template_id': None, 'theme': False}).json()
        self.assertNotIn('template', kept['config']); self.assertEqual(kept['theme_id'], 'warm-keynote')
        # A custom scene for a voiced chapter: a free 'custom' version through the worker.
        project, row, _ = self.ready_scene(self.client.get('/api/projects/' + self.pid).json())
        job = self.client.post(f'/api/projects/{self.pid}/visual/custom', headers=h, json={'scene_id': row['id'], 'expected_revision': project['revision'], 'source': SCENE})
        self.assertEqual(job.status_code, 202, job.text)
        self.assertEqual((job.json()['input_summary']['source'], job.json()['input_summary']['max_turns']), ('custom', 0))
        from services.tests.test_templates_api import passed
        from services.visual import worker
        seen = {}
        def launcher(command, **options):
            seen.update(input=json.loads(Path(command[-2]).read_text()), argv=command)
            out = Path(command[-1]); out.mkdir(); passed(out, SCENE, model='custom')
            process = Mock(); process.poll.return_value = 0; process.returncode = 0; return process
        with patch.object(worker, 'WORK_ROOT', self.store.public.resolve() / 'visual'), patch.object(worker, '_stop'):
            result = worker.run_once(self.client.app.state.visual, launcher=launcher)
        self.assertEqual(result['state'], 'succeeded', result.get('error'))
        self.assertTrue(seen['argv'][-3].endswith('scene-layout-job.ts'))
        self.assertEqual(seen['input']['custom']['source'], SCENE)

    def test_checking_a_scene_uses_estimated_timing_before_voice_and_returns_the_report(self):
        from services.visual import scene_check
        h = self.as_agent(self.token())
        scene = self.client.get('/api/projects/' + self.pid).json()['scenes'][0]
        seen = {}
        def run(command, **options):
            request = json.loads(Path(command[-2]).read_text()); seen.update(request=request)
            out = Path(command[-1]); out.mkdir(parents=True)
            (out / 'check.json').write_text(json.dumps({'passed': False, 'checks': [{'gate': 'audit', 'passed': False, 'detail': 'label-overlap title'}],
                                                        'audit': 'audit of frames 1: 1 high', 'frames': [str(out / 'frame-0001.png')]}))
            return Mock(returncode=0, stderr='')
        with patch.object(scene_check, 'CHECK_ROOT', self.store.public.resolve() / 'agent'), patch.object(scene_check.subprocess, 'run', side_effect=run):
            r = self.client.post(f'/api/projects/{self.pid}/visual/check', headers=h, json={'scene_id': scene['id'], 'source': SCENE})
        self.assertEqual(r.status_code, 200, r.text); r = r.json()
        self.assertEqual((r['timing'], r['passed'], r['chapter']), ('estimated', False, 1))
        self.assertEqual(seen['request']['source'], SCENE)
        cues = seen['request']['cues']
        self.assertEqual(''.join(c['text'] for c in cues), scene['scene']['narration']['text'])
        self.assertTrue(all(c['endFrame'] > c['startFrame'] for c in cues))

    def test_the_mcp_server_drives_the_api_over_stdio(self):
        """A real MCP client talks to `python -m services.mcp` over stdio; the server calls a live API."""
        from mcp import ClientSession, StdioServerParameters
        from mcp.client.stdio import stdio_client
        import uvicorn
        from services.api import local
        sock = socket.socket(); sock.bind(('127.0.0.1', 0)); port = sock.getsockname()[1]; sock.close()
        live = uvicorn.Server(uvicorn.Config(self.client.app, host='127.0.0.1', port=port, log_level='warning', lifespan='off'))
        thread = threading.Thread(target=live.run, daemon=True)
        with patch.object(local, 'HOSTS', local.HOSTS | {f'127.0.0.1:{port}'}):
            thread.start()
            for _ in range(50):
                if live.started: break
                time.sleep(0.1)
            token = self.token()
            env = {**os.environ, 'AICREATER_API': f'http://127.0.0.1:{port}', 'AICREATER_TOKEN': token, 'AICREATER_PROJECT': self.pid}
            params = StdioServerParameters(command=sys.executable, args=['-m', 'services.mcp'], env=env, cwd=str(Path(__file__).resolve().parents[2]))

            async def session():
                async with stdio_client(params) as (read, write):
                    async with ClientSession(read, write) as s:
                        await s.initialize()
                        names = [t.name for t in (await s.list_tools()).tools]
                        project = await s.call_tool('get_project', {})
                        templates = await s.call_tool('list_templates', {})
                        voice = await s.call_tool('request_voice', {})
                        bad = await s.call_tool('edit_chapter', {'chapter': 99, 'narration': 'x'})
                        return names, project, templates, voice, bad
            try:
                names, project, templates, voice, bad = asyncio.run(asyncio.wait_for(session(), 60))
            finally:
                live.should_exit = True; thread.join(10)
        self.assertIn('check_scene', names); self.assertIn('request_voice', names); self.assertGreaterEqual(len(names), 25)
        body = json.loads(project.content[0].text)
        self.assertEqual((body['project_id'], len(body['chapters'])), (self.pid, 1))
        self.assertGreaterEqual(len(json.loads(templates.content[0].text)['templates']), 12)
        asked = json.loads(voice.content[0].text)
        self.assertEqual(asked['state'], 'pending'); self.assertIn('confirm on the web page', asked['next'])
        self.assertTrue(bad.is_error); self.assertIn('chapter must be 1–1', bad.content[0].text)
