import tempfile
import unittest
from pathlib import Path
from unittest import mock

from services.visual import live_scenes


def _sample_project(project_id='test-live-proj', theme_id='blueprint', accent=None, layout_plan=None):
    return {
        'id': project_id,
        'title': '三层拆解 LLM Wiki',
        'theme_id': theme_id,
        'theme_accent': accent,
        'config': {'layout_plan': layout_plan} if layout_plan is not None else {},
        'scenes': [
            {'id': 's1', 'scene': {'narration': {'text': '为什么需要三层结构？把原始资料和知识库分开。'}}},
            {'id': 's2', 'scene': {'narration': {'text': '第一步先收集原始资料，第二步提炼结构化词条，第三步用统一模式校验，第四步持续回写更新。'}}},
            {'id': 's3', 'scene': {'narration': {'text': '好的知识库不是堆文件，而是让每次检索都能命中高密度结论。'}}},
        ],
    }


class LiveScenesTests(unittest.TestCase):
    def test_build_kit_theme_merges_custom_accent(self):
        proj = _sample_project(theme_id='blueprint', accent='#f59e0b')
        bundle = live_scenes.build_kit_theme(proj)
        self.assertEqual(bundle['id'], 'blueprint')
        self.assertEqual(bundle['props']['accent'], '#f59e0b')
        self.assertTrue(bundle['props']['accentSoft'].startswith('#f59e0b'))
        self.assertIn('fontDisplay', bundle['props'])
        self.assertIn('fontBody', bundle['props'])
        self.assertIn('fontMono', bundle['props'])
        self.assertIn(bundle['decoration'], ('none', 'grid', 'grain', 'scanlines'))

    def test_auto_layout_and_explicit_layout_compile_to_cjs(self):
        with tempfile.TemporaryDirectory() as tmp:
            with mock.patch.object(live_scenes, 'AGENT_ROOT', Path(tmp)):
                proj = _sample_project(
                    layout_plan={
                        'chapters': {
                            's2': {
                                'layout': 'concept',
                                'content': {
                                    'term': '三层架构',
                                    'definition': '用原始层、词条层与模式层隔离噪声与知识。',
                                    'parts': ['原始资料', 'Wiki 词条', 'Schema'],
                                },
                            }
                        }
                    }
                )
                result = live_scenes.build_live_scenes(proj)
                self.assertEqual(set(result['chapters'].keys()), {'s1', 's2', 's3'})
                # s1 -> auto title-card
                self.assertEqual(result['chapters']['s1']['source_kind'], 'auto')
                self.assertEqual(result['chapters']['s1']['layout_id'], 'title-card')
                self.assertIsNone(result['chapters']['s1']['error'])
                self.assertIn('createElement', result['chapters']['s1']['code'])
                # s2 -> explicit layout_plan concept
                self.assertEqual(result['chapters']['s2']['source_kind'], 'layout')
                self.assertEqual(result['chapters']['s2']['layout_id'], 'concept')
                self.assertIsNone(result['chapters']['s2']['error'])
                self.assertIn('三层架构', result['chapters']['s2']['code'])
                # s3 -> auto quote (last chapter)
                self.assertEqual(result['chapters']['s3']['source_kind'], 'auto')
                self.assertEqual(result['chapters']['s3']['layout_id'], 'quote')
                self.assertIsNone(result['chapters']['s3']['error'])

    def test_workspace_custom_scene_overrides_layout_and_enforces_sandbox(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            scenes_dir = root / 'ws-proj' / 'scenes'
            scenes_dir.mkdir(parents=True)
            (scenes_dir / 'chapter-1.tsx').write_text(
                "import React from 'react';\n"
                "import {Box} from './kit';\n"
                "export default function Scene({theme}: any) {\n"
                "  return <svg width={1920} height={1080}><Box id='b1' x={960} y={540} w={400} h={160} theme={theme} title='定制画布'/></svg>;\n"
                "}\n",
                encoding='utf-8',
            )
            (scenes_dir / 'chapter-2.tsx').write_text(
                "import fs from 'node:fs';\n"
                "export default function Scene() { return <div>{String(fs)}</div>; }\n",
                encoding='utf-8',
            )
            with mock.patch.object(live_scenes, 'AGENT_ROOT', root):
                result = live_scenes.build_live_scenes(_sample_project(project_id='ws-proj'))
                c1 = result['chapters']['s1']
                self.assertEqual(c1['source_kind'], 'workspace')
                self.assertEqual(c1['source_path'], 'scenes/chapter-1.tsx')
                self.assertIsNone(c1['error'])
                self.assertIn('定制画布', c1['code'])
                c2 = result['chapters']['s2']
                self.assertEqual(c2['source_kind'], 'workspace')
                self.assertIsNone(c2['code'])
                self.assertIn('不允许导入模块', c2['error'] or '')


    def test_the_scene_contract_refuses_globals_that_a_regex_would_miss(self):
        """Compiled with the export's checkSource: a global reached through string concatenation is refused. (What static
        checks cannot catch still only runs in the sandboxed preview frame, with no cookies or access to the API.)"""
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            scenes_dir = root / 'ws-proj' / 'scenes'
            scenes_dir.mkdir(parents=True)
            (scenes_dir / 'chapter-1.tsx').write_text(
                "import React from 'react';\n"
                "export default function Scene() { const f = globalThis['fet' + 'ch']; return <svg/>; }\n", encoding='utf-8')
            with mock.patch.object(live_scenes, 'AGENT_ROOT', root):
                c1 = live_scenes.build_live_scenes(_sample_project(project_id='ws-proj'))['chapters']['s1']
            self.assertIsNone(c1['code'])
            self.assertIn('globalThis', c1['error'] or '')


if __name__ == '__main__':
    unittest.main()
