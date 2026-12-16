"""Agent sessions through the API with stand-in agents: messages and their events, a conversation continued, a
permission asked of the person, stopping, the event stream, and that tokens cannot drive sessions."""
import json
import os
import threading
import time
import unittest

from services.tests import test_visual_api as base  # a module import: its test class is not collected again here


def wait_for(check, seconds=10):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        value = check()
        if value: return value
        time.sleep(0.05)
    raise AssertionError('timed out')


@unittest.skipUnless(os.environ.get('TEST_DATABASE_URL'), 'Requires disposable PostgreSQL')
class AgentSessionTests(unittest.TestCase):
    setUp = base.VisualApiTests.setUp

    def fake_runners(self):
        self.calls = []
        def codex(prompt, workdir, mcp, emit, thread_id=None, model=None, on_process=None):
            self.calls.append({'prompt': prompt, 'thread': thread_id, 'mcp': mcp, 'workdir': workdir, 'model': model})
            emit('tool', {'id': 't1', 'server': 'aicreater', 'name': 'get_project', 'args': {}, 'status': 'completed', 'result': '{}', 'error': None})
            emit('message', {'id': 'm1', 'text': '收到：' + prompt})
            emit('done', {'usage': {'input_tokens': 10}})
            return thread_id or 'thread-1'
        outer = self
        class Agy:
            def __init__(self, workdir, mcp, emit, ask, model=None, external_id=None):
                self.emit, self.ask, self.external_id, self.process = emit, ask, external_id, None
            def start(self): outer.started = getattr(outer, 'started', 0) + 1; return self.external_id or 'acp-1'
            def prompt(self, text):
                choice = self.ask({'title': '运行命令 ls', 'tool': {'name': 'run_command'}, 'options': [{'id': 'allow', 'name': '允许', 'kind': 'allow_once'}, {'id': 'no', 'name': '拒绝', 'kind': 'reject_once'}]})
                self.emit('message_delta', {'id': 'm', 'text': f'选择了 {choice}'}); self.emit('done', {'usage': {}})
            def cancel(self): pass
            def close(self): outer.closed = getattr(outer, 'closed', 0) + 1
        self.client.app.state.agents.runners = {'codex': codex, 'agy': Agy}

    def events(self, sid, after=0):
        return self.client.get(f'/api/agent/sessions/{sid}/events?after={after}&stream=false').json()

    def idle(self, sid):
        return wait_for(lambda: (e := self.events(sid))['session']['state'] == 'idle' and e)

    def test_a_codex_session_runs_turns_and_continues_the_conversation(self):
        self.fake_runners()
        made = self.client.post(f'/api/projects/{self.pid}/agent/sessions', json={'agent': 'codex', 'model': 'gpt-x'})
        self.assertEqual(made.status_code, 201, made.text); sid = made.json()['id']
        self.assertEqual(self.client.post(f'/api/agent/sessions/{sid}/messages', json={'text': '做一个两分钟的视频'}).status_code, 202)
        page = self.idle(sid)
        self.assertEqual([e['kind'] for e in page['events']], ['user', 'tool', 'message', 'done'])
        self.assertEqual(page['events'][2]['payload']['text'], '收到：做一个两分钟的视频')
        first = self.calls[0]
        self.assertIsNone(first['thread']); self.assertEqual(first['model'], 'gpt-x')
        self.assertEqual(first['mcp']['env']['AICREATER_PROJECT'], self.pid)
        self.assertTrue(first['mcp']['env']['AICREATER_TOKEN'].startswith('acr_'))
        self.assertTrue((__import__('pathlib').Path(first['workdir']) / 'AGENTS.md').is_file())
        # The session token reaches this project only, and cannot drive agent sessions itself.
        h = {'Authorization': 'Bearer ' + first['mcp']['env']['AICREATER_TOKEN']}
        self.assertEqual(self.client.get('/api/projects/' + self.pid, headers=h).status_code, 200)
        self.assertEqual(self.client.post(f'/api/agent/sessions/{sid}/messages', headers=h, json={'text': 'x'}).status_code, 403)
        last = page['events'][-1]['seq']
        self.client.post(f'/api/agent/sessions/{sid}/messages', json={'text': '第三章换成流程图'})
        page = self.idle(sid)
        self.assertEqual(self.calls[1]['thread'], 'thread-1')  # resumed
        self.assertEqual([e['kind'] for e in self.events(sid, last)['events']], ['user', 'tool', 'message', 'done'])
        self.assertEqual(self.client.get(f'/api/projects/{self.pid}/agent/sessions').json()['sessions'][0]['id'], sid)

    def test_an_antigravity_session_asks_the_person_and_keeps_one_process(self):
        self.fake_runners()
        sid = self.client.post(f'/api/projects/{self.pid}/agent/sessions', json={'agent': 'agy'}).json()['id']
        self.client.post(f'/api/agent/sessions/{sid}/messages', json={'text': '看看文件'})
        asked = wait_for(lambda: next((e for e in self.events(sid)['events'] if e['kind'] == 'permission'), None))
        self.assertEqual(asked['payload']['title'], '运行命令 ls')
        self.assertEqual(self.client.post(f'/api/agent/sessions/{sid}/messages', json={'text': '再来'}).status_code, 409)  # still running
        url = f'/api/agent/sessions/{sid}/permissions/{asked["payload"]["id"]}'
        self.assertEqual(self.client.post(url, json={'option_id': 'no'}).status_code, 200)
        page = self.idle(sid)
        self.assertIn('选择了 no', [e['payload'].get('text') for e in page['events']])
        self.assertEqual(self.client.post(url, json={'option_id': 'allow'}).status_code, 404)  # already answered
        self.client.post(f'/api/agent/sessions/{sid}/messages', json={'text': '再看一次'})
        asked = wait_for(lambda: [e for e in self.events(sid)['events'] if e['kind'] == 'permission'][1:] or None)[0]
        self.client.post(f'/api/agent/sessions/{sid}/permissions/{asked["payload"]["id"]}', json={'option_id': None})
        self.idle(sid)
        self.assertEqual(self.started, 1)  # the same agy process for both turns

    def test_stop_ends_a_waiting_turn_and_the_stream_replays_events(self):
        self.fake_runners()
        sid = self.client.post(f'/api/projects/{self.pid}/agent/sessions', json={'agent': 'agy'}).json()['id']
        self.client.post(f'/api/agent/sessions/{sid}/messages', json={'text': '开始'})
        wait_for(lambda: any(e['kind'] == 'permission' for e in self.events(sid)['events']))
        self.assertEqual(self.client.post(f'/api/agent/sessions/{sid}/stop', json={}).json()['state'], 'idle')
        page = self.idle(sid)
        self.assertIn('notice', [e['kind'] for e in page['events']])
        from unittest.mock import patch
        with patch('services.api.agent.STREAM_SECONDS', 1):  # the stream ends by itself after a second here
            r = self.client.get(f'/api/agent/sessions/{sid}/events?after=0')
        self.assertEqual(r.headers['content-type'].split(';')[0], 'text/event-stream')
        lines = r.text.splitlines()
        self.assertEqual(lines[0], 'event: events')
        self.assertEqual(json.loads(lines[1][6:])[0]['kind'], 'user')
        self.assertIn('event: session', lines)
        self.assertEqual(self.client.post(f'/api/projects/{self.pid}/agent/sessions', json={'agent': 'gpt'}).status_code, 422)
        self.client.post('/api/auth/register', json={'username': 'other_' + os.urandom(6).hex(), 'password': 'test-password-2026'})
        self.assertEqual(self.client.get(f'/api/agent/sessions/{sid}/events?stream=false').status_code, 404)
