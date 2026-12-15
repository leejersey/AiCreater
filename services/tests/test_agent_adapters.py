"""The Codex and Antigravity adapters against output recorded from the real CLIs (services/agent/fixtures/)."""
import json
import tempfile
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
