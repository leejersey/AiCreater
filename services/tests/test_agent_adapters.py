"""The Codex and Antigravity adapters against output recorded from the real CLIs (services/agent/fixtures/)."""
import json
import os
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

FIXTURES = Path(__file__).resolve().parents[1] / 'agent' / 'fixtures'


class CodexAdapterTests(unittest.TestCase):
    def test_a_recorded_turn_becomes_session_events(self):
        from services.agent.codex import events
        thread, out = None, []
        for line in (FIXTURES / 'codex-exec-mcp.jsonl').read_text().splitlines():
            t, e = events(line); thread = t or thread; out += e
        self.assertEqual(thread, '01a277f6-a1bf-7a11-8aa9-ce33bfb7393c')
        kinds = [k for k, _ in out]
        self.assertEqual(kinds, ['message', 'tool', 'tool', 'message', 'done'])  # the hooks warning is dropped
        running, finished = out[1][1], out[2][1]
        self.assertEqual((running['server'], running['name'], running['status']), ('spike', 'ping', 'running'))
        self.assertEqual((finished['status'], finished['result'], finished['args']), ('completed', 'pong: hello', {'text': 'hello'}))
        self.assertEqual(out[3][1]['text'], 'pong: hello')
        self.assertGreater(out[4][1]['usage']['input_tokens'], 0)
        self.assertEqual(events('not json'), (None, []))

    def test_a_resumed_turn_keeps_its_thread(self):
        from services.agent.codex import events
        lines = (FIXTURES / 'codex-exec-resume.jsonl').read_text().splitlines()
        self.assertEqual(events(lines[0])[0], '01a277f6-a1bf-7a11-8aa9-ce33bfb7393c')
        self.assertEqual([e for l in lines for e in events(l)[1]][0], ('message', {'id': 'item_1', 'text': 'hello'}))

    def test_the_command_mounts_our_server_sandboxed_and_turns_off_the_persons_own_servers(self):
        from services.agent import codex
        with tempfile.TemporaryDirectory() as home:
            config = Path(home) / 'config.toml'
            config.write_text('[mcp_servers.chatcut]\ncommand = "x"\n[mcp_servers.aicreater]\ncommand = "y"\n')
            with patch.object(codex, 'HOME_CONFIG', config):
                mcp = {'command': '/py', 'args': ['-m', 'services.mcp'], 'env': {'AICREATER_TOKEN': 'acr_t'}}
                first = codex.command('做个视频', '/w', mcp, model='gpt-x')
                again = codex.command('继续', '/w', mcp, thread_id='th1')
        flat = ' '.join(first)
        self.assertEqual(first[:2], ['codex', 'exec']); self.assertEqual(first[-1], '做个视频')
        for expected in ['sandbox_mode="workspace-write"', 'approval_policy="never"', 'mcp_servers.aicreater.command="/py"',
                         'mcp_servers.aicreater.args=["-m", "services.mcp"]', 'mcp_servers.aicreater.default_tools_approval_mode="approve"',
                         'mcp_servers.aicreater.env.AICREATER_TOKEN="acr_t"', 'mcp_servers.chatcut.enabled=false', 'model="gpt-x"']:
            self.assertIn(expected, flat)
        self.assertNotIn('mcp_servers.aicreater.enabled', flat)
        self.assertNotIn('dangerously', flat)
        self.assertEqual(again[:4], ['codex', 'exec', 'resume', 'th1'])

    def test_available_models_reads_visible_entries_ordered_by_priority_and_includes_configured_default(self):
        from services.agent import codex
        with tempfile.TemporaryDirectory() as home:
            config = Path(home) / 'config.toml'
            cache = Path(home) / 'models_cache.json'
            config.write_text('model = "custom-model"\nmodel_reasoning_effort = "high"\n', encoding='utf-8')
            cache.write_text(json.dumps({'models': [
                {'slug': 'hidden-m', 'display_name': 'Hidden', 'visibility': 'hide', 'priority': 0},
                {'slug': 'm-two', 'display_name': 'Model Two', 'visibility': 'list', 'priority': 2,
                 'default_reasoning_level': 'low', 'supported_reasoning_levels': [{'effort': 'low'}, {'effort': 'high'}]},
                {'slug': 'm-one', 'display_name': 'Model One', 'visibility': 'list', 'priority': 1,
                 'default_reasoning_level': 'medium', 'supported_reasoning_levels': [{'effort': 'low'}, {'effort': 'medium'}]},
            ]}), encoding='utf-8')
            with patch.object(codex, 'HOME_CONFIG', config), patch.object(codex, 'HOME_MODELS_CACHE', cache):
                self.assertEqual(codex.default_model(), 'custom-model')
                self.assertEqual(codex.default_reasoning_effort(), 'high')
                self.assertEqual(codex.available_models(), [
                    {'id': 'custom-model', 'name': 'custom-model', 'default_effort': 'high'},
                    {'id': 'm-one', 'name': 'Model One', 'efforts': ['low', 'medium'], 'default_effort': 'medium'},
                    {'id': 'm-two', 'name': 'Model Two', 'efforts': ['low', 'high'], 'default_effort': 'high'},
                ])
                mcp = {'command': '/py', 'args': ['-m', 'services.mcp'], 'env': {'AICREATER_TOKEN': 'acr_t'}}
                with_effort = ' '.join(codex.command('做个视频', '/w', mcp, model='m-two@high'))
                self.assertIn('model="m-two"', with_effort)
                self.assertIn('model_reasoning_effort="high"', with_effort)

    def test_run_turn_finishes_promptly_after_turn_completed_even_if_child_holds_stdout(self):
        import sys, time
        from services.agent import codex
        script = (
            'import sys, time; '
            'print(\'{"type":"thread.started","thread_id":"th-99"}\', flush=True); '
            'print(\'{"type":"item.completed","item":{"id":"m1","type":"agent_message","text":"OK"}}\', flush=True); '
            'print(\'{"type":"turn.completed","usage":{"input_tokens":10,"output_tokens":2}}\', flush=True); '
            'time.sleep(30)'
        )
        emitted = []
        with patch.object(codex, 'command', return_value=[sys.executable, '-c', script]):
            t0 = time.monotonic()
            tid = codex.run_turn('hi', '/tmp', {'command': '/py', 'args': [], 'env': {}}, lambda k, p: emitted.append((k, p)))
            elapsed = time.monotonic() - t0
        self.assertEqual(tid, 'th-99')
        self.assertEqual([k for k, _ in emitted], ['message', 'done'])
        self.assertLess(elapsed, 6)


class AcpAdapterTests(unittest.TestCase):
    def recorded(self):
        out = []
        for line in (FIXTURES / 'agy-acp-mcp.log').read_text().splitlines():
            if line.startswith('<< '):
                m = json.loads(line[3:])
                if m.get('method') == 'session/update': out.append(m['params']['update'])
                elif m.get('method') == 'session/request_permission': out.append({'permission': m['params']})
        return out

    def test_recorded_updates_become_session_events(self):
        from services.agent.acp import updates
        events = [e for u in self.recorded() if 'permission' not in u for e in updates(u)]
        kinds = [k for k, _ in events]
        self.assertIn('title', kinds); self.assertIn('message_delta', kinds)
        tools = [p for k, p in events if k == 'tool']
        mcp = [t for t in tools if t['name'] == 'ping']
        self.assertEqual(mcp[0]['server'], 'spike'); self.assertEqual(mcp[0]['args'], {'text': 'hello'})
        self.assertEqual(mcp[-1]['status'], 'completed')
        self.assertEqual(''.join(p['text'] for k, p in events if k == 'message_delta'), 'pong: hello')

    def test_only_our_own_tools_are_allowed_without_asking(self):
        from services.agent.acp import is_ours
        asked = [u['permission']['toolCall'] for u in self.recorded() if 'permission' in u]
        self.assertTrue(asked)
        self.assertFalse(is_ours(asked[0]))  # the recording used a server named "spike"
        ours = {**asked[0], 'args': {**asked[0]['args'], 'ServerName': 'aicreater'}}
        self.assertTrue(is_ours(ours))
        self.assertFalse(is_ours({'name': 'run_command', 'args': {'CommandLine': 'rm -rf /'}}))

    def test_reading_inside_the_working_directory_is_allowed_and_an_unanswered_request_refuses_only_that_call(self):
        import tempfile
        from services.agent import acp
        with tempfile.TemporaryDirectory() as w:
            os.makedirs(os.path.join(w, 'scenes'))
            search = {'name': 'mcp_agy-fast_fast_batch_search', 'args': {'cwd': w, 'queries': [{'path': 'scenes', 'type': 'glob', 'pattern': '*'}]}}
            self.assertTrue(acp.reads_inside(search, w))
            self.assertTrue(acp.reads_inside({'name': 'read_file', 'args': {'Path': os.path.join(w, 'AGENTS.md')}}, w))
            self.assertFalse(acp.reads_inside({'name': 'read_file', 'args': {'Path': '/etc/passwd'}}, w))
            self.assertFalse(acp.reads_inside({**search, 'args': {'cwd': w, 'queries': [{'path': '../..', 'pattern': '*'}]}}, w))
            self.assertFalse(acp.reads_inside({'name': 'mcp_agy-fast_fast_batch_search', 'args': {'cwd': '/'}}, w))
            self.assertFalse(acp.reads_inside({'name': 'run_command', 'args': {'cwd': w, 'CommandLine': 'rm -rf scenes'}}, w))
            written, asked = [], []
            s = acp.AcpSession(w, {}, lambda *_: None, lambda q: (asked.append(q), None)[1])
            s._write = written.append
            options = [{'optionId': 'allow', 'kind': 'allow_once'}, {'optionId': 'deny', 'kind': 'reject_once'}]
            s._request({'id': 1, 'method': 'session/request_permission', 'params': {'toolCall': search, 'options': options}})
            s._request({'id': 2, 'method': 'session/request_permission', 'params': {'toolCall': {'name': 'run_command', 'args': {}}, 'options': options}})
            self.assertEqual(len(asked), 1)
            self.assertEqual([m['result']['outcome'] for m in written], [{'outcome': 'selected', 'optionId': 'allow'}, {'outcome': 'selected', 'optionId': 'deny'}])

    def test_shutting_down_ends_every_agent_process(self):
        from services.agent.sessions import AgentSessions
        sessions = AgentSessions.__new__(AgentSessions)
        acp = type('Acp', (), {'closed': False, 'close': lambda self: setattr(self, 'closed', True)})()
        waiting = threading.Event()
        sessions.live, sessions.questions = {'s1': {'acp': acp}}, {'q': {'event': waiting, 'answer': 'allow', 'session': 's1'}}
        sessions.close_all()
        self.assertTrue(acp.closed); self.assertTrue(waiting.is_set()); self.assertIsNone(sessions.questions['q']['answer'])
        self.assertEqual(sessions.live, {})

    def test_a_reply_that_arrives_before_the_caller_waits_is_not_lost(self):
        from services.agent import acp
        s = acp.AcpSession('/w', {}, lambda *_: None, lambda *_: None)
        def answer_at_once(message):  # the reader thread handles the reply inside write, before _call waits
            s._results[message['id']] = {'id': message['id'], 'result': {'ok': True}}; s._waiting.pop(message['id']).set()
        s._write = answer_at_once
        self.assertEqual(s._call('session/set_mode', {}, 1), {'ok': True})
        def exit_at_once(message): s._waiting.pop(message['id']).set()  # the process ended: waiters released, no reply
        s._write = exit_at_once
        with self.assertRaisesRegex(RuntimeError, '退出'): s._call('session/prompt', {}, 1)

    def test_start_isolates_global_customizations_and_enables_auto_mode(self):
        from services.agent import acp
        calls = []
        class FakeProc:
            stdin = None
            stdout = iter([])
            def poll(self): return None
        with patch.object(acp.subprocess, 'Popen', return_value=FakeProc()) as popen, \
             patch.object(acp.AcpSession, '_call', side_effect=lambda m, p, t=None: (calls.append((m, p)), {'sessionId': 's1'} if m == 'session/new' else {})[1]):
            s = acp.AcpSession('/w', {'command': '/py', 'args': ['-m', 'services.mcp'], 'env': {}}, lambda *_: None, lambda *_: None, model='gemini-4-neon-high')
            self.assertEqual(s.start(), 's1')
        self.assertEqual(popen.call_args.args[0], ['agy', 'acp', '--include-default-customizations=false'])
        self.assertIn(('session/set_mode', {'sessionId': 's1', 'modeId': 'auto'}), calls)
        self.assertIn(('session/set_model', {'sessionId': 's1', 'modelId': 'gemini-4-neon-high'}), calls)
