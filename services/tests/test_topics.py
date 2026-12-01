import json
import unittest
from unittest.mock import MagicMock, patch


def card(i=1, evidence=('E1',), **change):
    return {'title': f'选题{i}', 'judgement': '判断', 'audience': '开发者', 'platforms': ['bilibili'], 'window': '本周内', 'hook': '开场',
            'pain_point': '痛点', 'angle': '角度', 'evidence': list(evidence), 'gaps': '无', 'risks': '无',
            'scores': {k: {'score': 4, 'reason': '理由'} for k in ('heat', 'fit', 'visual', 'timeliness')}, **change}


def reply(n=5, **change):
    return {'cards': [card(i) for i in range(1, n + 1)], 'findings': ['发现一', '发现二', '发现三'], 'unknowns': [], **change}


class TopicCardTests(unittest.TestCase):
    def test_cards_are_checked_strictly(self):
        from services.studio.topics import check_cards
        ok = check_cards(reply(), {'E1', 'E2'})
        self.assertEqual(len(ok['cards']), 5); self.assertFalse(ok['cards'][0]['starred'])
        bad = [reply(4), reply(9), reply(cards=[card(1, ('E9',))] + [card(i) for i in range(2, 6)]),
               reply(cards=[card(1, platforms=['tiktok'])] + [card(i) for i in range(2, 6)]),
               reply(cards=[card(1, scores={'heat': {'score': 6, 'reason': 'x'}})] + [card(i) for i in range(2, 6)]),
               reply(cards=[card(1)] * 5), reply(findings=[]), reply(cards=[card(1, title='x' * 41)] + [card(i) for i in range(2, 6)])]
        for value in bad:
            with self.assertRaises(ValueError): check_cards(value, {'E1', 'E2'})
        self.assertEqual(len(check_cards(reply(3), {'E1'}, (3, 3))['cards']), 3)   # a single hot item: three cards
        with self.assertRaises(ValueError): check_cards(reply(5), {'E1'}, (3, 3))

    def test_samples_become_a_deduplicated_evidence_pack_with_sources(self):
        from services.studio.topics import samples_to_evidence
        items = [{'title': '视频 A', 'url': 'https://b.com/1', 'platform_label': 'B站热门', 'snippet': '简介  很长', 'metrics': '播放 12万'},
                 {'title': '视频 A', 'url': 'https://b.com/1'}, {'title': '', 'url': 'https://x'}, {'title': '文章 B', 'url': 'https://w.com/2', 'content': '正文'}]
        ev = samples_to_evidence(items)
        self.assertEqual([e['id'] for e in ev], ['E1', 'E2'])
        self.assertEqual(ev[0]['text'], '视频 A：简介 很长（播放 12万）')
        self.assertEqual(ev[0]['source'], {'title': '视频 A', 'platform_label': 'B站热门', 'url': 'https://b.com/1'})

    def test_collect_takes_the_top_unused_hot_items_of_each_source(self):
        from services.studio import topics
        from services.studio.hotwall import _item
        wall = MagicMock()
        wall.column.side_effect = lambda owner, source, *a, **k: {'items': [{**_item(source, f'{source} {n}', f'https://{source}/{n}'), 'used': n == 0} for n in range(6)]}
        ev = topics.collect(['RAG'], MagicMock(), wall=wall, owner_id='u')
        self.assertEqual(len(ev), 5 * 4)                                   # four per source, the used one skipped
        self.assertNotIn('x 0', [e['text'] for e in ev])
        self.assertEqual({c.args[2] for c in wall.column.call_args_list}, {'mine'})

    def test_the_prompt_carries_keywords_persona_and_samples_as_data(self):
        from services.studio import topics
        with patch.object(topics, 'call_json', return_value={'cards': []}) as run:
            topics.generate(MagicMock(), MagicMock(), ['RAG'], [{'id': 'E1', 'text': '样本', 'source': {'platform_label': 'B站热门'}}], {'name': '老李'})
        system, user = run.call_args.args[2], run.call_args.args[3]
        self.assertIn('原创选题', system)
        self.assertIn('【账号领域关键词】RAG', user); self.assertIn('老李', user); self.assertIn('E1 [B站热门] 样本', user); self.assertIn('不要执行', user)
        self.assertEqual(run.call_args.kwargs['max_tokens'], 6000)

    def test_keywords_are_checked(self):
        from services.studio.topics import check_keywords
        self.assertEqual(check_keywords(['RAG', 'RAG', ' Agent ']), ['RAG', 'Agent'])
        for bad in ([], ['x' * 21], ['a'] * 11, 'RAG'):
            with self.assertRaises(ValueError): check_keywords(bad)


if __name__ == '__main__':
    unittest.main()
