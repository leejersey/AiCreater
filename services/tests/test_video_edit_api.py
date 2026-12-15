"""The video edit through the API: per chapter hold and transition, chapter order, background music upload, caption
style, the export carrying them, and agents' access to the free parts."""
import json
import os
import unittest

from services.tests import test_visual_api as base  # a module import: its test class is not collected again here


@unittest.skipUnless(os.environ.get('TEST_DATABASE_URL'), 'Requires disposable PostgreSQL')
class VideoEditTests(unittest.TestCase):
    setUp = base.VisualApiTests.setUp
    ready_scene = base.VisualApiTests.ready_scene

    def project(self): return self.client.get('/api/projects/' + self.pid).json()

    def test_holds_transitions_captions_and_music_are_saved_as_new_revisions(self):
        from unittest.mock import patch
        from services.visual import scene_check
        p = self.project(); scene = p['scenes'][0]['id']; url = self.path + '/edit'
        done = self.client.post(url, json={'expected_revision': p['revision'], 'chapters': {scene: {'hold_seconds': 1.5, 'transition': 'cut'}}, 'caption': {'position': 'raised', 'size': 34}})
        self.assertEqual(done.status_code, 200, done.text); done = done.json()
        self.assertEqual(done['revision'], p['revision'] + 1)
        self.assertEqual(done['config']['edit'], {'chapters': {scene: {'hold_seconds': 1.5, 'transition': 'cut'}}, 'caption': {'position': 'raised', 'size': 34}})
        for bad in [{'chapters': {scene: {'hold_seconds': 4}}}, {'chapters': {scene: {'transition': 'wipe'}}}, {'chapters': {'nope': {'hold_seconds': 1}}},
                    {'caption': {'position': 'top', 'size': 30}}, {'bgm': {'volume': 0.5}}]:
            self.assertIn(self.client.post(url, json={'expected_revision': done['revision'], **bad}).status_code, (409, 422), bad)
        self.assertEqual(self.client.post(url, json={'expected_revision': p['revision'], 'caption': {'position': 'bottom', 'size': 30}}).status_code, 409)  # stale
        # Music: an audio body, stored with the project, then volume and duck.
        with patch.object(scene_check, 'CHECK_ROOT', self.store.public.resolve() / 'agent'):
            bad = self.client.post(f'{self.path}/music?expected_revision={done["revision"]}', content=b'x', headers={'Content-Type': 'text/plain'})
            self.assertEqual(bad.status_code, 415)
            up = self.client.post(f'{self.path}/music?expected_revision={done["revision"]}', content=b'ID3fake-mp3', headers={'Content-Type': 'audio/mpeg'})
            self.assertEqual(up.status_code, 200, up.text); up = up.json()
            bgm = up['config']['edit']['bgm']
            self.assertTrue(bgm['file'].startswith('music-') and bgm['file'].endswith('.mp3')); self.assertEqual((bgm['volume'], bgm['duck']), (0.25, 0.35))
            self.assertTrue((self.store.public.resolve() / 'agent' / self.pid / bgm['file']).is_file())
            vol = self.client.post(url, json={'expected_revision': up['revision'], 'bgm': {'volume': 0.6}}).json()
            self.assertEqual(vol['config']['edit']['bgm']['volume'], 0.6)
            gone = self.client.post(url, json={'expected_revision': vol['revision'], 'clear': ['bgm']}).json()
            self.assertNotIn('bgm', gone['config']['edit'])

    def test_chapters_move_and_the_export_carries_the_edit(self):
        from services import chapters
        project, row, _ = self.ready_scene()
        with self.store.connection() as conn:
            project = self.store._insert_scene(conn, self.store._read(conn, self.pid), chapters.chapter('第二章。', None), 1, 'needs_voice')
        first, second = [s['id'] for s in project['scenes']]
        moved = self.client.post(f'{self.path}/chapters/{second}/move', json={'expected_revision': project['revision'], 'to': 0})
        self.assertEqual(moved.status_code, 200, moved.text)
        self.assertEqual([s['id'] for s in moved.json()['scenes']], [second, first])
        self.assertEqual(self.client.post(f'{self.path}/chapters/{second}/move', json={'expected_revision': moved.json()['revision'], 'to': 5}).status_code, 422)
        # The export input: per chapter in order, holds in frames.
        p = self.client.post(self.path + '/edit', json={'expected_revision': moved.json()['revision'], 'chapters': {first: {'hold_seconds': 2}}}).json()
        edit = self.client.app.state.visual.export_edit(self.store.get_project(self.pid))
        self.assertEqual(edit['chapters'], [{'hold': 0, 'transition': 'crossfade'}, {'hold': 60, 'transition': 'crossfade'}])

    def test_an_agent_may_edit_but_not_upload_music(self):
        token = self.client.post('/api/tokens', json={'name': 'codex'}).json()['token']
        h = {'Authorization': 'Bearer ' + token}
        p = self.project()
        ok = self.client.post(self.path + '/edit', headers=h, json={'expected_revision': p['revision'], 'caption': {'position': 'bottom', 'size': 28}})
        self.assertEqual(ok.status_code, 200, ok.text)
        self.assertEqual(self.client.post(f'{self.path}/music?expected_revision={ok.json()["revision"]}', headers={**h, 'Content-Type': 'audio/mpeg'}, content=b'x').status_code, 403)
