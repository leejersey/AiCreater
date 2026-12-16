import unittest

from services import themes
from services.projects.store import StoreError


class ThemeRegistryTests(unittest.TestCase):
    def test_courses_from_before_themes_use_the_default(self):
        self.assertEqual(themes.effective({}), 'blueprint')
        self.assertEqual(themes.effective({'theme_id': 'removed-theme'}), 'blueprint')
        self.assertEqual(themes.effective({'theme_id': 'chalk-garden'}), 'chalk-garden')

    def test_snapshots_are_copies_of_the_theme_files(self):
        snapshot = themes.snapshot('blueprint')
        snapshot['colors']['background'] = '#000000'
        self.assertEqual(themes.snapshot('blueprint')['colors']['background'], '#0e1a2e')
        with self.assertRaises(StoreError): themes.snapshot('../blueprint')
        with self.assertRaises(StoreError): themes.require(None)


    def test_a_course_accent_replaces_the_accent_and_its_translucent_fill(self):
        theme = themes.snapshot('chalk-garden', '#7dd3fc')
        self.assertEqual((theme['colors']['accent'], theme['colors']['accentSoft']), ('#7dd3fc', '#7dd3fc24'))
        self.assertEqual(themes.snapshot('chalk-garden')['colors']['accent'], '#facc15')
        self.assertIsNone(themes.check_accent('blueprint', None))
        with self.assertRaises(StoreError): themes.check_accent('blueprint', '#10203a')  # dark on dark
        self.assertEqual(round(themes.contrast('#000000', '#ffffff')), 21)

    def test_scene_props_have_the_keys_the_renderer_gives_scenes_and_v1_files_get_the_v1_look(self):
        import re
        from pathlib import Path
        source = (Path(themes.THEMES_DIR).parent / 'src' / 'index.ts').read_text(encoding='utf-8')
        declared = re.search(r"SCENE_THEME_PROPS_TYPE='\{(.*?)\}'", source).group(1)
        keys = {part.split(':')[0].rstrip('?') for part in declared.split(';') if part}
        for theme_id in [t['id'] for t in themes.summaries()]:
            self.assertEqual(set(themes.scene_props(themes.snapshot(theme_id))), keys, theme_id)
        v1 = {**themes.snapshot('blueprint'), 'schemaVersion': 'scene-theme:1', 'decoration': 'grain'}
        for k in ('background', 'surface', 'type', 'motion'): v1.pop(k, None)
        self.assertEqual(themes.look(v1)['background'], {'kind': 'grain', 'colors': [], 'intensity': 1, 'drift': False})
        self.assertEqual(themes.scene_props(v1)['motionEntrance'], 'rise')
        self.assertEqual(themes.scene_props(themes.snapshot('warm-keynote'))['fontDisplay'], '"Smiley Sans", "Noto Sans SC", sans-serif')

    def test_the_gallery_lists_every_motion_part_and_only_serves_known_files(self):
        names = [p['name'] for p in themes.motion_parts()]
        self.assertIn('TypeOn', names)
        kit = (themes.MOTION_FILE.parent / 'kit.tsx').read_text(encoding='utf-8')
        for name in names: self.assertRegex(kit, rf'export function {name}\(', name)
        with self.assertRaises(StoreError): themes.motion_file('../kit')
        with self.assertRaises(StoreError): themes.preview_file('../blueprint')
        self.assertEqual(len(themes.summaries()), 10)
        self.assertTrue(all(isinstance(t['image'], bool) and t['fonts']['display'] for t in themes.summaries()))


if __name__ == '__main__': unittest.main()
