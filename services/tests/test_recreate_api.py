"""复刻 and 风格库 through the API: a reference video becomes a recreation project with its shots and frames, the agent's
draft theme, comparison and proposal, the person's save to the shared library (theme, template, scene examples), and
who may see and delete what."""
import json
import os
import subprocess
import tempfile
import unittest
import uuid
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

from services.projects.store import ROOT
from services.tests import test_visual_api as base


def reference_video(path):
    """Six seconds in three colors with noise (so the file is larger than an ordinary request body): two shot changes."""
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-filter_complex',
                    'color=c=red:s=640x360:d=2[a];color=c=blue:s=640x360:d=2[b];color=c=green:s=640x360:d=2[c];[a][b][c]concat=n=3:v=1:a=0,noise=alls=40:allf=t',
                    '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', str(path)], check=True, capture_output=True)


def png(path, color='white'):
    path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', f'color=c={color}:s=480x270:d=1', '-frames:v', '1', str(path)], check=True, capture_output=True)


@unittest.skipUnless(os.environ.get('TEST_DATABASE_URL'), 'Requires disposable PostgreSQL')
class RecreateApiTests(unittest.TestCase):
    setUp_base = base.VisualApiTests.setUp

    def setUp(self):
        self.setUp_base()
        stack = ExitStack(); self.addCleanup(stack.close)
        self.agent_root = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        from services.agent import workdir
        from services.studio import recreate
        stack.enter_context(patch.object(workdir, 'AGENT_ROOT', self.agent_root))
        stack.enter_context(patch.object(recreate, 'AGENT_ROOT', self.agent_root))
        self.video = self.agent_root / 'ref.mp4'
        reference_video(self.video)

    def upload(self):
        response = self.client.post('/api/recreations/upload', content=self.video.read_bytes(),
                                    headers={'Content-Type': 'video/mp4', 'X-Filename': 'viral.mp4'})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def neon(self, **colors):
        theme = json.loads((ROOT / 'packages/scene-themes/themes/neon.json').read_text())
        theme['colors'].update(colors)
        return theme

    def test_a_reference_video_becomes_a_recreation_with_shots_frames_and_an_index(self):
        from services.api.local import MAX_BODY
        self.assertGreater(self.video.stat().st_size, MAX_BODY, 'the upload streams past the ordinary body limit')
        project = self.upload()
        self.assertEqual(project['title'], '复刻：viral')
        state = self.client.get(f"/api/projects/{project['id']}/recreation").json()
        self.assertEqual(state['recreation']['status'], 'ready')
        shots = state['reference']['shots']
        self.assertGreaterEqual(len(shots), 3, shots)  # red, blue, green
        self.assertEqual(shots[0]['start'], 0)
        self.assertEqual(set(shots[0]['frames']), {'start', 'middle', 'end'})
        self.assertTrue(shots[0]['entrance'])
        for name in ['sheet.jpg', 'video.mp4', shots[1]['frames']['middle']]:
            self.assertEqual(self.client.get(f"/api/projects/{project['id']}/reference/{name}").status_code, 200, name)
        self.assertEqual(self.client.get(f"/api/projects/{project['id']}/reference/../AGENTS.md").status_code, 404)
        self.assertFalse(any(p.name.startswith('recreate-') for p in (ROOT / 'output/studio/uploads').glob('*')), 'the upload is removed')
        # The agent's working directory tells it this is a recreation.
        from services.agent import workdir
        agents = (workdir.sync(project['id']) / 'AGENTS.md').read_text()
        self.assertIn('这是一个复刻项目', agents)
        self.assertEqual(self.client.get(f'/api/projects/{self.pid}/recreation').status_code, 409, 'an ordinary project is not a recreation')

    def test_the_draft_theme_is_checked_by_the_renderer_and_used_by_the_project(self):
        project = self.upload()
        path = f"/api/projects/{project['id']}/recreation/theme"
        bad = self.client.post(path, json={'theme': self.neon(foreground='#2a2040')})
        self.assertEqual(bad.status_code, 422); self.assertIn('foreground contrast', bad.text)
        good = self.client.post(path, json={'theme': self.neon(accent='#ff7ae0', accentSoft='#ff7ae026')})
        self.assertEqual(good.status_code, 200, good.text)
        draft = good.json()['theme']
        self.assertRegex(draft, r'^draft-[a-z0-9]{8}$')
        current = self.client.get(f"/api/projects/{project['id']}").json()
        self.assertEqual(current['theme_id'], draft)
        # Changing the draft moves the revision even though the id stays.
        again = self.client.post(path, json={'theme': self.neon(accent='#ff9ae8', accentSoft='#ff9ae826')}).json()
        self.assertGreater(again['revision'], good.json()['revision'])
        self.assertNotIn(draft, [t['id'] for t in self.client.get('/api/themes').json()], 'drafts are not in the library')

    def test_compare_propose_save_and_who_may_delete(self):
        from services.accounts.tokens import Tokens
        project = self.upload(); pid = project['id']
        self.client.post(f'/api/projects/{pid}/recreation/theme', json={'theme': self.neon()})
        self.assertEqual(self.client.post(f'/api/projects/{pid}/recreation/compare', json={'chapter': 1, 'shot': 1}).status_code, 409)
        for frame in (10, 40, 80): png(self.agent_root / pid / 'checks' / 'chapter-1-abcd1234' / f'frame-{frame:04d}.png')
        compared = self.client.post(f'/api/projects/{pid}/recreation/compare', json={'chapter': 1, 'shot': 2})
        self.assertEqual(compared.status_code, 200, compared.text)
        self.assertTrue(Path(compared.json()['image']).is_file())
        self.assertEqual(self.client.post(f'/api/projects/{pid}/recreation/compare', json={'chapter': 1, 'shot': 40}).status_code, 422)
        # The agent proposes with its session token; it may not save.
        user = self.client.get('/api/auth/me').json()['id']
        agent = {'Authorization': 'Bearer ' + Tokens(self.store).create_session(user, pid)}
        (self.agent_root / pid / 'scenes').mkdir(parents=True, exist_ok=True)
        (self.agent_root / pid / 'scenes' / 'chapter-1.tsx').write_text('export default function Scene(){return null;}')
        proposal = {'name': '霓虹快节奏', 'theme_name': '霓虹玻璃', 'summary': 'AI 话题', 'sample_chapters': [1], 'style_summary': '深紫光斑，玻璃卡片，快节奏。',
                    'formula': {'name': '霓虹快节奏', 'fits': 'AI 话题', 'hook_pattern': '大字冲击', 'rhythm': '快-慢-快', 'ending': '清单收尾',
                                'variations': '数字可换成对比', 'visual_rules': ['玻璃卡片', '光斑背景'], 'avoid': ['大段文字'], 'steps': [{'role': '钩子', 'seconds': 5, 'does': '大字', 'technique': '冲击'},
                                {'role': '证据', 'seconds': 10, 'does': '数字', 'technique': '滚动'}, {'role': '总结', 'seconds': 8, 'does': '清单', 'technique': '逐条'}]},
                    'layouts': [['title-card'], ['big-number'], ['checklist']]}
        bad = self.client.post(f'/api/projects/{pid}/recreation/propose', headers=agent, json={**proposal, 'layouts': [['nope'], ['big-number'], ['checklist']]})
        self.assertEqual(bad.status_code, 422)
        done = self.client.post(f'/api/projects/{pid}/recreation/propose', headers=agent, json=proposal)
        self.assertEqual(done.status_code, 200, done.text)
        self.assertEqual(self.client.post(f'/api/projects/{pid}/recreation/save', headers=agent, json={}).status_code, 403)
        saved = self.client.post(f'/api/projects/{pid}/recreation/save', json={})
        self.assertEqual(saved.status_code, 200, saved.text); saved = saved.json()
        self.assertRegex(saved['theme_id'], r'^lib-[a-z0-9]{8}$'); self.assertEqual(saved['examples'], 1)
        library = [t for t in self.client.get('/api/themes').json() if t['id'] == saved['theme_id']]
        self.assertEqual([(t['name_zh'], t['library']) for t in library], [('霓虹玻璃', True)])
        templates = self.client.get('/api/templates').json()
        mine = [t for t in templates['own'] if t['id'] == saved['template_id']]
        self.assertEqual([(t['theme'], t['examples'], t['source']) for t in mine], [(saved['theme_id'], 1, 'recreate')])
        examples = self.client.get('/api/library/examples', headers=agent).json()['templates']
        self.assertIn(saved['template_id'], [t['id'] for t in examples])
        self.assertEqual(self.client.get(f'/api/projects/{pid}/recreation').json()['recreation']['status'], 'saved')
        # The template keeps the reference's look, so scenes made with it are compared with the reference.
        look = self.client.get(f"/api/templates/{saved['template_id']}").json()['look']
        self.assertEqual(set(look), {'ink', 'colors', 'still'}); self.assertTrue(0 <= look['ink'] <= 1)
        # A new video can use the library theme like a built-in one (and its template).
        made = self.client.post('/api/projects', json={'title': '用库里的主题', 'source_text': '一句话。', 'theme_id': saved['theme_id'], 'theme_chosen': True,
                                                         'template_id': saved['template_id']})
        self.assertEqual((made.status_code, made.json()['theme_id']), (201, saved['theme_id']))
        from services import themes
        from services.visual.scene_check import reference_image, reference_look
        new = made.json()
        self.assertEqual(reference_look(new, themes.course_snapshot(new)), look)
        self.assertTrue(reference_image(new).endswith(f'{pid}/reference/sheet.jpg'), 'judged against the reference it was recreated from')
        # Everyone sees them; only the creator deletes.
        self.client.cookies.clear()
        self.client.post('/api/auth/register', json={'username': 'other_' + uuid.uuid4().hex[:12], 'password': 'test-password-2026'})
        shared = self.client.get('/api/templates').json()['shared']
        self.assertIn(saved['template_id'], [t['id'] for t in shared])
        self.assertEqual(self.client.post(f"/api/templates/{saved['template_id']}/delete", json={}).status_code, 403)
        self.assertEqual(self.client.post(f"/api/themes/{saved['theme_id']}/delete", json={}).status_code, 403)


if __name__ == '__main__': unittest.main()
