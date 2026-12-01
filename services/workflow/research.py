"""Hotspot research, URL extraction and viral-structure deconstruction for manuscript generation.

Stage 1: Tavily multi-platform search + Tavily Extract (with safe pinned_get fallback) + LLM viral brief deconstruction.
Stage 2 (trends.py) and Stage 3 (social_providers.py) plug into this module cleanly without changing the brief contract.
Never log API keys or raw user text."""
import hashlib
import html
import json
import logging
import os
import re
from urllib.parse import urlsplit

import httpx

from services.accounts.model_settings import DEEPSEEK_BASE_URL
from services.workflow.destination import pinned_get, pinned_post
from services.workflow import usage_log
from services.workflow.providers import ProviderError, _status

log = logging.getLogger(__name__)

TAVILY_SEARCH_URL = 'https://api.tavily.com/search'
TAVILY_EXTRACT_URL = 'https://api.tavily.com/extract'

PLATFORMS = {
    'all': {'label': '全网热点', 'domains': []},
    'wechat': {'label': '公众号', 'domains': ['mp.weixin.qq.com']},
    'xiaohongshu': {'label': '小红书', 'domains': ['xiaohongshu.com']},
    'douyin': {'label': '抖音', 'domains': ['douyin.com']},
    'x': {'label': 'X / Twitter', 'domains': ['x.com', 'twitter.com']},
    'bilibili': {'label': 'B站', 'domains': ['bilibili.com']},
    'youtube': {'label': 'YouTube', 'domains': ['youtube.com', 'youtu.be']},
    'zhihu': {'label': '知乎', 'domains': ['zhihu.com']},
    'tech': {'label': '科技媒体', 'domains': ['36kr.com', 'huxiu.com', 'sspai.com', 'github.com', 'huggingface.co']},
}

VIRAL_STYLES = {
    'balanced': {'label': '均衡爆款（干货+钩子）', 'guide': '兼顾前 3 秒强钩子与扎实信息密度，逻辑顺滑、案例具体。'},
    'short_video': {'label': '强钩子短视频节奏', 'guide': '前 3 秒用反差/痛点直接抓人，短句快节奏、每 15–20 秒一个小反转或金句，结尾有互动引导。'},
    'deep_article': {'label': '深度公众号拆解', 'guide': '由真实热点事件或痛点故事切入，层层拆解底层逻辑与关键案例，观点鲜明有记忆点。'},
    'myth_bust': {'label': '反常识 / 避坑打假', 'guide': '先抛出大众普遍误区制造认知冲突，再用真实事实与对比逐条纠偏，给出可执行结论。'},
}



def _clean_text(value, limit, name, *, allow_empty=False):
    if not isinstance(value, str):
        raise ValueError(f'{name}: string expected')
    cleaned = re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]', ' ', value).strip()
    if not cleaned:
        if allow_empty:
            return ''
        raise ValueError(f'{name}: must not be empty')
    if len(cleaned) > limit:
        cleaned = cleaned[:limit].rstrip()
    return cleaned


def detect_platform(url: str) -> str:
    host = (urlsplit(url or '').hostname or '').lower()
    for key, meta in PLATFORMS.items():
        if key == 'all':
            continue
        for domain in meta['domains']:
            if host == domain or host.endswith('.' + domain):
                return key
    return 'web'


def platform_label(key: str) -> str:
    if key in PLATFORMS:
        return PLATFORMS[key]['label']
    if key == 'manual':
        return '手动导入'
    if key == 'hackernews':
        return 'Hacker News'
    if key == 'github':
        return 'GitHub'
    return '网页'


def _item_id(url: str, title: str) -> str:
    raw = (url or title or 'item').encode('utf-8', errors='ignore')
    return hashlib.sha256(raw).hexdigest()[:12]


def _tavily_key(api_key: str | None = None) -> str:
    key = (api_key if api_key is not None else os.getenv('TAVILY_API_KEY', '')).strip()
    if not key:
        raise ProviderError('research', 'missing_setting', '尚未配置 TAVILY_API_KEY，请在 .env 中配置后重启服务，或使用「粘贴链接 / 爆款文案」与「今日热榜」。')
    return key


def _strip_html(raw_html: str) -> tuple[str, str]:
    title_match = re.search(r'<title[^>]*>(.*?)</title>', raw_html, flags=re.IGNORECASE | re.DOTALL)
    title = html.unescape(re.sub(r'\s+', ' ', title_match.group(1))).strip() if title_match else ''
    cleaned = re.sub(r'<(script|style|noscript|svg|header|footer|nav)[^>]*>[\s\S]*?</\1>', ' ', raw_html, flags=re.IGNORECASE)
    cleaned = re.sub(r'<[^>]+>', '\n', cleaned)
    cleaned = html.unescape(cleaned)
    lines = [re.sub(r'\s+', ' ', ln).strip() for ln in cleaned.splitlines()]
    text = '\n'.join(ln for ln in lines if len(ln) >= 2)
    return title[:160], text[:4000]


def extract_url_content(url: str, *, client: httpx.Client, api_key: str | None = None, env=None) -> dict:
    """Extract readable text/transcript from a URL (YouTube/Bilibili specialized, TikHub for Douyin/XHS, Tavily Extract, pinned_get fallback)."""
    target = _clean_text(url, 500, 'url')
    parts = urlsplit(target)
    if parts.scheme != 'https' or not parts.hostname:
        raise ProviderError('research', 'input_limit', '仅支持有效的 https:// 链接')
    plat = detect_platform(target)

    # Stage 2: specialized Bilibili / YouTube extractor (metadata + captions/transcript)
    if plat in ('bilibili', 'youtube'):
        try:
            from services.workflow.trends import extract_video_url
            video_item = extract_video_url(target, plat, client=client, env=env)
            if video_item and video_item.get('content'):
                return video_item
        except Exception as exc:
            log.info('event=video_extract_fallback platform=%s reason=%s', plat, type(exc).__name__)

    # Stage 3: specialized TikHub extractor for Douyin / Xiaohongshu when configured
    if plat in ('douyin', 'xiaohongshu'):
        try:
            from services.workflow.social_providers import extract_social_url
            social_item = extract_social_url(target, plat, client=client, env=env)
            if social_item and social_item.get('content'):
                return social_item
        except Exception as exc:
            log.info('event=social_extract_fallback platform=%s reason=%s', plat, type(exc).__name__)

    key = (api_key if api_key is not None else (os.environ if env is None else env).get('TAVILY_API_KEY', '')).strip()
    if key:
        try:
            response = pinned_post(
                client, TAVILY_EXTRACT_URL,
                headers={'Content-Type': 'application/json'},
                json={'api_key': key, 'urls': [target]},
                stage='research', env=env,
            )
            if response.status_code == 200 and len(response.content) <= 2 * 1024 * 1024:
                results = response.json().get('results') or []
                if results:
                    raw = results[0]
                    content = (raw.get('raw_content') or raw.get('content') or '').strip()
                    if content:
                        first_line = next((ln.strip('# ').strip() for ln in content.splitlines() if ln.strip()), '')
                        title = (raw.get('title') or first_line or target)[:160]
                        return {
                            'id': _item_id(target, title),
                            'title': title,
                            'url': target,
                            'platform': plat,
                            'platform_label': platform_label(plat),
                            'snippet': content[:360],
                            'content': content[:4000],
                            'published_at': '',
                            'score': 1.0,
                            'metrics': '',
                            'provider': 'tavily_extract',
                        }
        except httpx.HTTPError:
            pass

    # Safe fallback: direct pinned_get (HTTPS + public IP only, no redirects)
    try:
        resp = pinned_get(
            client, target,
            headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'},
            stage='research', env=env,
        )
        if resp.status_code >= 400:
            raise ProviderError('research', 'transport_error', f'无法抓取该链接（HTTP {resp.status_code}），该平台可能有访问限制，建议直接复制爆款文案粘贴导入。')
        if len(resp.content) > 2 * 1024 * 1024:
            raise ProviderError('research', 'response_limit', '网页内容过大，请直接复制正文粘贴导入。')
        title, text = _strip_html(resp.text)
        if len(text) < 30:
            raise ProviderError('research', 'invalid_response', '未能从该链接提取到有效正文（可能需要登录或触发反爬），建议直接复制原文粘贴导入。')
        return {
            'id': _item_id(target, title or target),
            'title': title or target,
            'url': target,
            'platform': plat,
            'platform_label': platform_label(plat),
            'snippet': text[:360],
            'content': text[:4000],
            'published_at': '',
            'score': 1.0,
            'metrics': '',
            'provider': 'direct_fetch',
        }
    except httpx.HTTPError:
        raise ProviderError('research', 'transport_error', '抓取链接失败，建议直接复制原文或口播稿粘贴导入。') from None


def check_brief(value) -> dict:
    """Strictly validate a ResearchBrief (limits in packages/contracts/limits.json) before it feeds ideation or a manuscript.
    Hooks and pain points may be empty: a topic typed in with a few hot items has facts but no ready-made hooks."""
    from services.contracts import BRIEF as B
    if not isinstance(value, dict):
        raise ValueError('research: object expected')
    def items(key):
        got, (low, high) = value.get(key), B[key]
        if got is None and low == 0: return []
        if not isinstance(got, list) or not low <= len(got) <= high: raise ValueError(f'research.{key}: {low}–{high} items')
        return got
    facts, hooks, pain_points = items('facts'), items('hooks'), items('pain_points')
    viral_style = value.get('viral_style') or 'balanced'
    if viral_style not in B['viral_styles']:
        raise ValueError('research.viral_style: unknown')
    sources_in = value.get('sources') or []
    if not isinstance(sources_in, list) or len(sources_in) > B['sources'][1]:
        raise ValueError(f"research.sources: at most {B['sources'][1]} items")
    sources = []
    for s in sources_in:
        if not isinstance(s, dict):
            raise ValueError('research.source: object expected')
        sources.append({
            'title': _clean_text(s.get('title') or '参考素材', B['source_title'], 'source.title'),
            'platform_label': _clean_text(s.get('platform_label') or '网页', B['source_platform_label'], 'source.platform_label'),
            'url': _clean_text(s.get('url') or '', B['source_url'], 'source.url', allow_empty=True),
        })
    return {
        'facts': [_clean_text(f, B['fact'], 'fact') for f in facts],
        'hooks': [_clean_text(h, B['hook'], 'hook') for h in hooks],
        'pain_points': [_clean_text(p, B['pain_point'], 'pain_point') for p in pain_points],
        'pacing': _clean_text(value.get('pacing') or '', B['pacing'], 'pacing'),
        'viral_style': viral_style,
        'sources': sources,
    }


def brief_lines(brief: dict) -> list[str]:
    """Render a validated ResearchBrief into prompt instructions for ideation & manuscript generation."""
    style = VIRAL_STYLES.get(brief.get('viral_style') or 'balanced', VIRAL_STYLES['balanced'])
    lines = [
        '【热点与爆款参考简报（已核实参考素材，请优先吸收其真实事实与爆款节奏，禁止照抄原文，不要编造简报之外的具体数字）】',
        f'爆款节奏偏好：{style["label"]}（{style["guide"]}）',
        '真实事实与案例弹药（编号与课程证据包一致）：',
        *[f'- E{i} {f}' for i, f in enumerate(brief['facts'], 1)],
        '可借鉴的高点击开场钩子：',
        *[f'- {h}' for h in brief['hooks']],
        '观众痛点与争议焦点：',
        *[f'- {p}' for p in brief['pain_points']],
        f'推荐叙事骨架：{brief["pacing"]}',
    ]
    return lines
