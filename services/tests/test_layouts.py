"""Layout fields (services/visual/layouts.py, mirroring packages/scene-layouts) and the built-in templates."""
import unittest


class LayoutTests(unittest.TestCase):
    def test_content_is_checked_and_normalised_like_the_ts_side(self):
        from services.visual import layouts as L
        self.assertGreaterEqual(len(L.ids()), 16)
        self.assertEqual(L.check_content('title-card', {'title': '  两个  词 ', 'subtitle': ''}), {'title': '两个 词'})
        bars = L.check_content('bars', {'title': 't', 'bars': [{'label': 'a', 'value': 1.26}, {'label': 'b', 'value': 2.0}]})
        self.assertEqual([b['value'] for b in bars['bars']], [1.3, 2])
        self.assertIs(type(bars['bars'][1]['value']), int)  # 2.0 is written as 2, as JSON.stringify would
        for layout_id, value, message in [
            ('dialogue', {'messages': [{'speaker': '你', 'text': '在吗', 'side': 'up'}, {'speaker': 'AI', 'text': '在', 'side': 'left'}]}, 'left / right'),
            ('dialogue', {'messages': []}, '2–4 项'),
            ('title-card', {'title': '字' * 19}, '最多 18 个字'),
            ('title-card', {'title': 't', 'extra': 1}, '没有字段 extra'),
            ('bars', {'title': 't', 'bars': [{'label': 'a', 'value': -1}, {'label': 'b', 'value': 1}]}, '数字'),
            ('bars', {'title': 't', 'bars': [{'label': 'a', 'value': True}, {'label': 'b', 'value': 1}]}, '数字'),
        ]:
            with self.assertRaisesRegex(ValueError, message): L.check_content(layout_id, value)
        self.assertEqual(L.safe_text('见 https://x.com 和 url(evil)'), '见 https：//x.com 和 url（evil)')

    def test_an_agent_scene_keeps_the_shape_of_its_words(self):
        from services.visual.layouts import check_shape
        old = {'title': '旧', 'items': [{'label': 'a', 'n': 1}], 'on': True}
        self.assertEqual(check_shape(old, {'title': '新', 'items': [{'label': 'b', 'n': 2}, {'label': 'c', 'n': 3}], 'on': False}),
                         {'title': '新', 'items': [{'label': 'b', 'n': 2}, {'label': 'c', 'n': 3}], 'on': False})
        for bad in [{'title': '新', 'items': [], 'on': True, 'x': 1}, {'title': 1, 'items': [], 'on': True},
                    {'title': '新', 'items': [{'label': 'b'}], 'on': True}, {'title': 'x' * 201, 'items': [], 'on': True},
                    {'title': '新', 'items': [{'label': 'b', 'n': 1}] * 21, 'on': True}]:
            with self.assertRaises(ValueError): check_shape(old, bad)

    def test_built_in_templates_are_valid_and_their_examples_fit_their_layouts(self):
        from services.studio import templates
        built = templates.builtin()
        self.assertGreaterEqual(len(built), 12)
        for t in built.values():
            self.assertEqual(len(t['layouts']), len(t['formula']['steps']), t['id'])
            self.assertEqual(len(t['example']['chapters']), len(t['layouts']), t['id'])
            self.assertTrue(set(t['categories']) <= set(templates.CATEGORIES), t['id'])
        self.assertEqual(set(templates.ROLE_LAYOUTS), set(__import__('services.contracts', fromlist=['FORMULA']).FORMULA['roles']))

    def test_the_fill_prompt_lists_layouts_and_template_steps_and_the_reply_is_checked(self):
        from services.studio.templates import builtin
        from services.visual.layout_fill import check_plan, prompt_material, step_of
        template = builtin()['three-myths']
        text = prompt_material(['第一章。', '第二章。', '第三章。'], template)
        self.assertIn('myth-fact', text); self.assertIn('第 1 步 钩子', text); self.assertIn('第 3 章（模版第', text)
        self.assertEqual([step_of(i, 8, [1] * 5) for i in range(8)], [0, 0, 1, 1, 2, 3, 3, 4])
        ok = {'chapters': [{'layout': 'quote', 'content': {'quote': '少即是多'}}]}
        self.assertEqual(check_plan(ok, 1), [{'layout': 'quote', 'content': {'quote': '少即是多'}}])
        for bad, message in [({'chapters': []}, '正好 1'), ({'chapters': [{'layout': 'nope', 'content': {}}]}, '没有版式'),
                             ({'chapters': [{'layout': 'quote', 'content': {}}]}, '第 1 章 quote')]:
            with self.assertRaisesRegex(ValueError, message): check_plan(bad, 1)
