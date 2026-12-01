"""The limits both sides check come from one file (packages/contracts/limits.json)."""
import unittest


class ContractTests(unittest.TestCase):
    def test_brief_limits_come_from_the_shared_file(self):
        from services.contracts import BRIEF
        from services.workflow.research import check_brief
        ok = {'facts': ['事实'], 'hooks': [], 'pain_points': [], 'pacing': '节奏', 'viral_style': 'balanced', 'sources': []}
        self.assertEqual(check_brief(ok)['hooks'], [])                       # a typed-in topic's brief has no hooks yet
        # The API trims an over-long fact to the shared limit (the web refuses longer ones): what it returns always fits.
        self.assertEqual(len(check_brief({**ok, 'facts': ['字' * (BRIEF['fact'] + 40)]})['facts'][0]), BRIEF['fact'])
        with self.assertRaises(ValueError): check_brief({**ok, 'facts': ['事实'] * (BRIEF['facts'][1] + 1)})

    def test_formula_limits_come_from_the_shared_file(self):
        from services.contracts import FORMULA
        from services.studio.breakdowns import check_formula
        from services.tests.test_breakdowns import formula
        with self.assertRaises(ValueError): check_formula(formula(name='名' * (FORMULA['name'] + 1)))
        self.assertEqual(len(check_formula(formula(steps=[{**formula()['steps'][0], 'seconds': FORMULA['step_seconds'][1]}] * 3))['steps']), 3)


if __name__ == '__main__':
    unittest.main()
