"""Agent skills: generated from the repository's data, consistent with the MCP tools, and the person's own skills."""
import asyncio
import re
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


class AgentSkillTests(unittest.TestCase):
    def test_generated_skills_cover_every_template_and_layout(self):
        from services.agent.skills import layouts_md, templates_md
        from services.studio.templates import builtin
        from services.visual.layouts import ids
        t, l = templates_md(), layouts_md()
        for template_id in builtin(): self.assertIn(f'`{template_id}`', t)
        for layout_id in ids(): self.assertIn(f'## `{layout_id}`', l)
        self.assertIn('（≤18 字）', l)

    def test_every_tool_the_skills_mention_exists_on_the_mcp_server(self):
        from services.agent import workdir
        from services.mcp.server import server
        tools = {t.name for t in asyncio.run(server.list_tools())}
        with tempfile.TemporaryDirectory() as d, patch.object(workdir, 'AGENT_ROOT', Path(d)):
            root = workdir.sync('p1')
            texts = [(root / 'AGENTS.md').read_text()] + [p.read_text() for p in (root / 'skills' / 'agent').glob('*.md')]
        mentioned = {m for text in texts for m in re.findall(r'`([a-z_]+)`', text) if '_' in m}
        from services.visual.layouts import catalog
        fields = {k for spec in catalog() for k, f in spec['fields'].items()} | {k for spec in catalog() for f in spec['fields'].values() for k in f.get('fields', {})}
        unknown = sorted(m for m in mentioned if m not in tools | fields | {'project_id', 'failed_checks'})
        self.assertEqual(unknown, [], 'skills mention tools the MCP server does not have')

    def test_the_persons_own_skills_are_written_listed_and_removed(self):
        from services.agent import workdir
        with tempfile.TemporaryDirectory() as d, patch.object(workdir, 'AGENT_ROOT', Path(d)):
            workdir.write_skill('p1', '我的风格', '# 我的风格\n\n多用比喻。')
            names = {s['name']: s for s in workdir.skills('p1')}
            self.assertTrue(names['我的风格']['mine']); self.assertFalse(names['video-workflow']['mine'])
            self.assertIn('skills/mine/我的风格.md', (Path(d) / 'p1' / 'AGENTS.md').read_text())
            for bad in ['../x', 'a/b', '']:
                with self.assertRaises(ValueError): workdir.write_skill('p1', bad, 'x')
            workdir.delete_skill('p1', '我的风格')
            self.assertNotIn('我的风格', {s['name'] for s in workdir.skills('p1')})
            with self.assertRaises(FileNotFoundError): workdir.delete_skill('p1', '我的风格')

    def test_project_memory_and_context_survive_workdir_sync(self):
        from services.agent import workdir
        with tempfile.TemporaryDirectory() as d, patch.object(workdir, 'AGENT_ROOT', Path(d)):
            self.assertEqual(workdir.read_memory('p1')['markdown'], '')
            saved = workdir.write_memory('p1', '- 受众：开发者\n- 风格：克制硬核')
            self.assertIn('克制硬核', saved['markdown'])
            workdir.write_context('p1', '# 最近对话上下文\n\n- **用户**：目前什么进度')
            workdir.sync('p1')
            self.assertIn('克制硬核', workdir.read_memory('p1')['markdown'])
            self.assertIn('目前什么进度', workdir.read_context('p1'))
            self.assertIn('MEMORY.md', (Path(d) / 'p1' / 'AGENTS.md').read_text(encoding='utf-8'))
            cleared = workdir.write_memory('p1', '   ')
            self.assertEqual(cleared['markdown'], '')
