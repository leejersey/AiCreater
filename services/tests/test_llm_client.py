"""The one model client: request body, error mapping and usage recording, written once for every content call."""
import unittest
from unittest.mock import MagicMock, patch

import httpx

from services.accounts.model_settings import LLM
from services.workflow import llm_client
from services.workflow.providers import ProviderError


def reply(payload, status=200, size=2):
    return MagicMock(status_code=status, content=b'x' * size, json=lambda: payload)


class LlmClientTests(unittest.TestCase):
    def setUp(self):
        patcher = patch('services.workflow.destination.socket.getaddrinfo', return_value=[(2, 1, 6, '', ('93.184.216.34', 443))])
        patcher.start(); self.addCleanup(patcher.stop)
        self.llm = LLM('https://api.deepseek.com', 'sk', 'deepseek-flash', 'env', None)

    def test_the_body_carries_json_mode_and_the_deepseek_switch_only_where_it_applies(self):
        body = llm_client.request_body(self.llm, [{'role': 'user', 'content': 'x'}], max_tokens=100, json_mode=True)
        self.assertEqual((body['response_format'], body['thinking']), ({'type': 'json_object'}, {'type': 'disabled'}))
        other = llm_client.request_body(LLM('https://x.example', 'sk', 'm', 'account', 'v'), [], max_tokens=1)
        self.assertNotIn('thinking', other); self.assertNotIn('response_format', other)

    def test_every_failure_becomes_a_provider_error_with_the_stage(self):
        body = llm_client.request_body(self.llm, [], max_tokens=1)
        cases = [(reply({}, 500), 'http_error'), (reply({'choices': []}, size=2 * 1024 * 1024), 'response_limit'),
                 (reply({'choices': [{'finish_reason': 'content_filter', 'message': {}}]}), 'response_filtered'),
                 (reply({'nope': 1}), 'invalid_response')]
        for response, code in cases:
            client = MagicMock(); client.post.return_value = response
            with self.assertRaises(ProviderError) as ctx: llm_client.chat(self.llm, client, body, stage='s')
            self.assertEqual((ctx.exception.stage, ctx.exception.code), ('s', code))
        client = MagicMock(); client.post.side_effect = httpx.ConnectError('down')
        with self.assertRaises(ProviderError) as ctx: llm_client.chat(self.llm, client, body, stage='s')
        self.assertEqual(ctx.exception.code, 'transport_error')
        with self.assertRaises(ProviderError) as ctx: llm_client.chat(LLM('https://api.deepseek.com', '', 'm', 'env', None), MagicMock(), body, stage='s')
        self.assertEqual(ctx.exception.code, 'missing_setting')

    def test_usage_is_recorded_once_per_call_with_its_kind(self):
        client = MagicMock(); client.post.return_value = reply({'choices': [{'finish_reason': 'stop', 'message': {'content': '好'}}], 'usage': {'prompt_tokens': 3, 'completion_tokens': 2}})
        with patch('services.workflow.usage_log.record') as recorded:
            choice = llm_client.chat(self.llm, client, llm_client.request_body(self.llm, [], max_tokens=1), stage='manuscript', kind='manuscript_hooks', user_id='u')
        self.assertEqual(llm_client.content(choice), '好')
        self.assertEqual((recorded.call_count, recorded.call_args.args[1], recorded.call_args.args[3]), (1, 'manuscript_hooks', 'u'))
        self.assertEqual(llm_client.content({'finish_reason': 'length', 'message': {'content': '半句'}}), '')


if __name__ == '__main__':
    unittest.main()
