"""热点墙: each source parsed from a recorded-shape response, fallbacks when a key is missing, failures kept to one column."""
import unittest
from unittest.mock import MagicMock, patch

from services.studio import hotwall


def reply(payload, status=200):
    return MagicMock(status_code=status, json=lambda: payload, content=b'{}')


class HotWallSourceTests(unittest.TestCase):
    def test_github_new_repositories_by_stars_with_the_types_keywords(self):
        repos = {'items': [{'full_name': 'a/agent', 'html_url': 'https://github.com/a/agent', 'description': '一个 Agent 框架', 'stargazers_count': 2100,
                            'language': 'Python', 'owner': {'login': 'a'}, 'created_at': '2026-11-25T00:00:00Z'},
                           {'full_name': 'b/rag', 'html_url': 'https://github.com/b/rag', 'description': None, 'stargazers_count': 90000, 'owner': {}}]}
        with patch.object(hotwall, 'pinned_get', return_value=reply(repos)) as get:
            col = hotwall.fetch('github', 'ai', 'week', client=MagicMock(), env={})
        self.assertIn('llm+OR+ai-agent', get.call_args.args[1].replace('%20', '+'))
        self.assertNotIn('Authorization', get.call_args.kwargs['headers'])
        self.assertEqual((col['status'], col['via'], col['message']), ('ok', 'api', ''))
        self.assertEqual([i['title'] for i in col['items']], ['b/rag', 'a/agent'])   # by stars
        self.assertEqual(col['items'][1]['metrics'], '★ 2100 · Python'); self.assertEqual(col['items'][0]['metrics'], '★ 9.0万')
        with patch.object(hotwall, 'pinned_get', return_value=reply({}, 403)):
            limited = hotwall.fetch('github', 'ai', 'week', client=MagicMock(), env={'GITHUB_TOKEN': 't'})
        self.assertEqual(limited['status'], 'error'); self.assertIn('GITHUB_TOKEN', limited['message'])

    def test_x_and_youtube_fall_back_to_search_results_and_say_so(self):
        found = {'results': [{'title': '帖子', 'url': 'https://x.com/someone/status/1', 'content': 'LLM 新进展', 'score': 0.8},
                             {'title': '主页', 'url': 'https://x.com/someone', 'content': '', 'score': 0.9},
                             {'title': '视频', 'url': 'https://www.youtube.com/watch?v=abc', 'content': '讲解', 'score': 0.5}]}
        with patch.object(hotwall, 'pinned_post', return_value=reply(found)) as post:
            x = hotwall.fetch('x', 'ai', 'day', client=MagicMock(), env={'TAVILY_API_KEY': 'k'})
            yt = hotwall.fetch('youtube', 'ai', 'day', client=MagicMock(), env={'TAVILY_API_KEY': 'k'})
        self.assertEqual(post.call_args_list[0].kwargs['json']['include_domains'], ['x.com', 'twitter.com'])
        self.assertEqual(post.call_args_list[0].kwargs['json']['time_range'], 'day')
        self.assertEqual(([i['title'] for i in x['items']], x['items'][0]['author'], x['via']), (['帖子'], '@someone', 'search'))
        self.assertEqual(x['message'], '检索结果，不是实时热榜')
        self.assertEqual([i['url'] for i in yt['items']], ['https://www.youtube.com/watch?v=abc'])
        self.assertEqual(hotwall.fetch('x', 'ai', 'day', client=MagicMock(), env={})['status'], 'needs_config')

    def test_youtube_uses_the_data_api_when_configured(self):
        search = {'items': [{'id': {'videoId': 'v1'}, 'snippet': {'title': 'Agent 实战', 'channelTitle': '频道', 'publishedAt': '2026-11-28T00:00:00Z'}}]}
        stats = {'items': [{'id': 'v1', 'statistics': {'viewCount': '320000'}}]}
        with patch.object(hotwall, 'pinned_get', side_effect=[reply(search), reply(stats)]) as get:
            col = hotwall.fetch('youtube', 'ai', 'week', client=MagicMock(), env={'YOUTUBE_API_KEY': 'yk'})
        self.assertIn('order=viewCount', get.call_args_list[0].args[1])
        self.assertEqual((col['via'], col['items'][0]['metrics'], col['items'][0]['author']), ('api', '播放 32.0万', '频道'))

    def test_douyin_needs_tikhub_and_hacker_news_reads_algolia(self):
        self.assertEqual(hotwall.fetch('douyin', 'ai', 'week', client=MagicMock(), env={})['message'], hotwall.NEEDS['douyin'])
        hits = {'hits': [{'objectID': '1', 'title': 'Show HN: agent', 'url': 'https://example.com', 'points': 300, 'num_comments': 40, 'author': 'pg'}]}
        with patch.object(hotwall, 'pinned_get', return_value=reply(hits)):
            hn = hotwall.fetch('hackernews', 'ai', 'week', client=MagicMock(), env={})
        self.assertEqual(len(hn['items']), 1)   # the same story from both searches appears once
        self.assertEqual(hn['items'][0]['metrics'], '300 points · 40 comments')

    def test_a_failing_source_is_one_columns_error_and_types_pick_their_terms(self):
        import httpx
        with patch.object(hotwall, 'pinned_get', side_effect=httpx.ConnectError('down')):
            col = hotwall.fetch('bilibili', 'ai', 'week', client=MagicMock(), env={})
        self.assertEqual((col['status'], col['items']), ('error', []))
        self.assertEqual(hotwall.terms_for('mine', ['RAG', '向量库'])[0], ['RAG', '向量库'])
        self.assertEqual(hotwall.terms_for('ai', query='Claude，MCP')[1], ['Claude', 'MCP'])
        from services.projects.store import StoreError
        for bad in (lambda: hotwall.terms_for('mine', []), lambda: hotwall.terms_for('nope'),
                    lambda: hotwall.fetch('weibo', 'ai', 'week', client=MagicMock(), env={})):
            with self.assertRaises(StoreError): bad()


class XTitleTests(unittest.TestCase):
    def test_search_page_titles_become_the_post(self):
        self.assertEqual(hotwall.x_post_title('Dhanian 🗯️ on X: "Most people think an AI agent is just an LLM" / X', 'Most people think an AI agent is just an LLM connected to tools'),
                         ('Most people think an AI agent is just an LLM', ''))
        self.assertEqual(hotwall.x_post_title('SandboxAQ on X', 'Quantum + AI agents for drug discovery'), ('Quantum + AI agents for drug discovery', ''))
        self.assertEqual(hotwall.x_post_title('A plain title', '正文'), ('A plain title', '正文'))


class HotItemCheckTests(unittest.TestCase):
    def test_items_sent_back_by_the_page_are_checked(self):
        from services.studio.chosen import check_item
        from services.projects.store import StoreError
        good = hotwall._item('github', 'a/agent', 'https://github.com/a/agent', summary='s', heat=5)
        self.assertEqual(check_item(good)['title'], 'a/agent')
        self.assertEqual(check_item({**good, 'url': 'http://themouseless.dev/vim/'})['url'], 'http://themouseless.dev/vim/')   # some HN links
        for bad in ({**good, 'url': 'javascript:alert(1)'}, {**good, 'source': 'weibo'}, {**good, 'id': 'x'}, {**good, 'title': ''}):
            with self.assertRaises(StoreError): check_item(bad)



class CardResearchTests(unittest.TestCase):
    def test_a_card_becomes_a_brief_the_api_accepts_with_its_sources_once(self):
        from services.studio.chosen import card_to_research
        from services.workflow.research import check_brief
        from services.tests.test_topics import card
        evidence = [{'id': 'E1', 'text': '长样本' * 80, 'source': {'title': '文章 A', 'platform_label': '网页', 'url': 'https://a'}},
                    {'id': 'E2', 'text': '样本二', 'source': {'title': '文章 A', 'platform_label': '网页', 'url': 'https://a'}}]
        brief = card_to_research(card(1, ('E1', 'E2', 'E9')), evidence)
        self.assertEqual(check_brief(brief)['facts'], brief['facts'])
        self.assertEqual((len(brief['facts']), len(brief['facts'][0]) <= 160), (2, True))   # the unknown E9 is skipped
        self.assertEqual(brief['sources'], [{'title': '文章 A', 'platform_label': '网页', 'url': 'https://a'}])
        self.assertIn('核心判断：判断', brief['pacing'])



class PlanAndPreviewTests(unittest.TestCase):
    def test_a_card_gives_the_manuscript_a_chosen_direction(self):
        from services.studio.chosen import card_to_plan
        from services.studio.topics import check_cards
        from services.tests.test_topics import card, reply
        from services.tests.test_breakdowns import formula
        hinted = check_cards(reply(cards=[card(i, structure='myth', chapters=['误区', '真相', '怎么做']) for i in range(1, 6)]), {'E1'})['cards'][0]
        self.assertEqual((hinted['structure'], hinted['chapters']), ('myth', ['误区', '真相', '怎么做']))
        loose = check_cards(reply(cards=[card(i, structure='rap', chapters=['只有一个']) for i in range(1, 6)]), {'E1'})['cards'][0]
        self.assertNotIn('structure', loose); self.assertNotIn('chapters', loose)          # bad hints are dropped, not fatal
        self.assertEqual(card_to_plan(hinted)['chapters'], ['误区', '真相', '怎么做'])
        self.assertEqual(card_to_plan(card(1), formula())['chapters'][0], '钩子：抛出误区')
        self.assertEqual(card_to_plan(card(1))['structure'], 'problem')

    def test_readme_openings_are_plain_text(self):
        text = '# Agent\n[![ci](https://x/b.svg)](https://x)\n<p align="center"><img src="a.png"></p>\n一个 **Agent** 框架，见 [文档](https://d).\n```bash\npip install x\n```\n- 支持 MCP'
        self.assertEqual(hotwall.readme_excerpt(text), 'Agent 一个 **Agent** 框架，见 文档. 支持 MCP')
        self.assertEqual(hotwall.readme_excerpt('简介\n| a | b |\n|---|---|\n| 1 | 2 |\n结尾'), '简介 结尾')         # tables are left out
        self.assertLessEqual(len(hotwall.readme_excerpt('字' * 2000)), 360)


class OwnershipTests(unittest.TestCase):
    def test_one_rule_for_whose_a_row_is(self):
        from services.projects.ownership import owns
        self.assertTrue(owns('u1', 'u1')); self.assertFalse(owns('u1', 'u2')); self.assertFalse(owns('u1', None))
        self.assertTrue(owns(None, None)); self.assertFalse(owns(None, 'u1'))          # local signed-out rows stay local

    def test_course_paths_are_the_only_ones_checked_by_parameter_name(self):
        from services.api.accounts import COURSE_PATHS
        self.assertTrue('/api/projects/x/visual/j/accept'.startswith(COURSE_PATHS))
        self.assertFalse('/api/studio/ideas/x'.startswith(COURSE_PATHS))


if __name__ == '__main__':
    unittest.main()
