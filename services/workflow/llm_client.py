"""The one way the content side talks to an OpenAI-compatible chat model: the request body (with the DeepSeek-only
switch), the pinned request, status / size / filter checks, usage recording and the provider-error mapping. Callers
(content_skills.call_json, the manuscript helpers) keep only what is theirs: prompts, checks and retries."""
import httpx

from services.accounts.model_settings import DEEPSEEK_BASE_URL
from services.workflow import usage_log
from services.workflow.destination import pinned_post
from services.workflow.providers import ProviderError, _status

MAX_RESPONSE = 1024 * 1024
NO_THINKING = ('deepseek-flash', 'deepseek-v4-flash')


def request_body(llm, messages, *, max_tokens, json_mode=False):
    body = {'model': llm.model, 'messages': messages, 'max_tokens': max_tokens}
    if json_mode: body['response_format'] = {'type': 'json_object'}
    # A DeepSeek-only switch: other OpenAI-compatible services may reject unknown fields.
    if llm.model in NO_THINKING and llm.base_url == DEEPSEEK_BASE_URL: body['thinking'] = {'type': 'disabled'}
    return body


def chat(llm, client, body, *, stage, kind=None, user_id=None):
    """The first choice of one completion. Raises ProviderError (labelled `stage`) for a missing key, an HTTP error, an
    oversized or malformed reply, a filtered generation or a failed connection; usage is recorded as `kind`."""
    if not llm.api_key: raise ProviderError('config', 'missing_setting', '请在个人中心配置模型，或在服务端设置 DEEPSEEK_API_KEY')
    try:
        response = pinned_post(client, llm.base_url.rstrip('/') + '/chat/completions', headers={'Authorization': 'Bearer ' + llm.api_key}, json=body)
        _status(response, stage)
        if len(response.content) > MAX_RESPONSE: raise ProviderError(stage, 'response_limit', 'Response exceeds 1 MiB')
        usage_log.record(llm, kind or stage, response, user_id)
        choice = response.json()['choices'][0]
        if not isinstance(choice, dict): raise TypeError('choice')
    except ProviderError:
        raise
    except httpx.HTTPError:
        raise ProviderError(stage, 'transport_error', 'Provider request failed') from None
    except (KeyError, IndexError, AttributeError, TypeError, ValueError):
        raise ProviderError(stage, 'invalid_response', 'Expected a complete response') from None
    if choice.get('finish_reason') == 'content_filter': raise ProviderError(stage, 'response_filtered', 'Generation was filtered')
    return choice


def content(choice):
    """The text of a finished choice ('' when the model stopped for another reason)."""
    message = choice.get('message') if isinstance(choice.get('message'), dict) else {}
    return (message.get('content') or '') if choice.get('finish_reason') == 'stop' else ''
