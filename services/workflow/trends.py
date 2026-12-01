"""Bilibili / YouTube video extraction (subtitles and stats) for article and breakdown links. The trending feeds moved to
services/studio/hotwall.py.

Every outbound request uses pinned_get / pinned_post (HTTPS + public IP check, no proxy bypass) and bounded timeouts.
Failures in one source degrade gracefully without breaking other sources."""
from datetime import datetime, timedelta, timezone
import hashlib
import html
import json
import logging
import re
from urllib.parse import parse_qs, quote, urlsplit

import httpx

from services.workflow.destination import pinned_get

log = logging.getLogger(__name__)

_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'


def _id(url: str, title: str) -> str:
    return hashlib.sha256((url or title).encode('utf-8', errors='ignore')).hexdigest()[:12]


def _fmt_num(n: int | float | None) -> str:
    if not n:
        return '0'
    n = int(n)
    if n >= 10000:
        return f'{n / 10000:.1f}万'
    return str(n)


def _extract_bvid(url: str) -> str | None:
    match = re.search(r'(BV[0-9A-Za-z]{10})', url)
    return match.group(1) if match else None


def _extract_youtube_id(url: str) -> str | None:
    parts = urlsplit(url)
    host = (parts.hostname or '').lower()
    if host.endswith('youtu.be'):
        vid = parts.path.strip('/').split('/')[0]
        return vid if re.fullmatch(r'[A-Za-z0-9_-]{11}', vid) else None
    qs = parse_qs(parts.query)
    if 'v' in qs and qs['v']:
        vid = qs['v'][0]
        return vid if re.fullmatch(r'[A-Za-z0-9_-]{11}', vid) else None
    match = re.search(r'/(?:shorts|embed|live)/([A-Za-z0-9_-]{11})', parts.path)
    return match.group(1) if match else None


def extract_video_url(url: str, platform: str, *, client: httpx.Client, env=None) -> dict | None:
    """Specialized extractor for Bilibili (view API metadata + engagement) and YouTube (watch page + caption tracks)."""
    if platform == 'bilibili':
        bvid = _extract_bvid(url)
        if not bvid:
            return None
        resp = pinned_get(
            client,
            f'https://api.bilibili.com/x/web-interface/view?bvid={bvid}',
            headers={'User-Agent': _UA, 'Referer': 'https://www.bilibili.com/'},
            stage='research', env=env,
        )
        if resp.status_code != 200 or len(resp.content) > 1024 * 1024:
            return None
        data = resp.json().get('data') or {}
        title = (data.get('title') or '').strip()
        if not title:
            return None
        stat = data.get('stat') or {}
        owner = (data.get('owner') or {}).get('name') or ''
        desc = (data.get('desc') or '').strip()
        dynamic = (data.get('dynamic') or '').strip()
        pages = [p.get('part', '').strip() for p in (data.get('pages') or []) if p.get('part')]
        metrics = f'播放 {_fmt_num(stat.get("view"))} · 点赞 {_fmt_num(stat.get("like"))} · 投币 {_fmt_num(stat.get("coin"))} · 收藏 {_fmt_num(stat.get("favorite"))}'
        sections = [
            f'视频标题：{title}',
            f'UP主：{owner}' if owner else '',
            f'互动数据：{metrics}',
            f'简介：{desc}' if desc else '',
            f'动态说明：{dynamic}' if dynamic and dynamic != desc else '',
            ('分P章节：' + ' / '.join(pages[:10])) if len(pages) > 1 else '',
        ]
        content = '\n'.join(s for s in sections if s)
        return {
            'id': _id(url, title),
            'title': title[:160],
            'url': url,
            'platform': 'bilibili',
            'platform_label': 'B站',
            'snippet': (desc or metrics)[:360],
            'content': content[:4000],
            'published_at': '',
            'score': 1.0,
            'metrics': metrics,
            'provider': 'bilibili_view',
        }

    if platform == 'youtube':
        vid = _extract_youtube_id(url)
        if not vid:
            return None
        watch_url = f'https://www.youtube.com/watch?v={vid}'
        resp = pinned_get(
            client, watch_url,
            headers={'User-Agent': _UA, 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'},
            stage='research', env=env,
        )
        if resp.status_code != 200 or len(resp.content) > 4 * 1024 * 1024:
            return None
        page = resp.text
        match = re.search(r'ytInitialPlayerResponse\s*=\s*(\{.+?\});', page)
        if not match:
            return None
        try:
            player = json.loads(match.group(1))
        except json.JSONDecodeError:
            return None
        details = player.get('videoDetails') or {}
        title = (details.get('title') or '').strip()
        author = (details.get('author') or '').strip()
        desc = (details.get('shortDescription') or '').strip()
        views = details.get('viewCount')
        metrics = f'观看 {_fmt_num(int(views))}' if views and str(views).isdigit() else ''

        transcript = ''
        tracks = (((player.get('captions') or {}).get('playerCaptionsTracklistRenderer') or {}).get('captionTracks')) or []
        if tracks:
            chosen = next((t for t in tracks if str(t.get('languageCode', '')).startswith('zh')), None) or \
                     next((t for t in tracks if str(t.get('languageCode', '')).startswith('en')), None) or tracks[0]
            base_url = (chosen.get('baseUrl') or '').strip()
            if base_url.startswith('https://'):
                try:
                    cap_resp = pinned_get(client, base_url, headers={'User-Agent': _UA}, stage='research', env=env)
                    if cap_resp.status_code == 200 and len(cap_resp.content) <= 2 * 1024 * 1024:
                        chunks = re.findall(r'<text[^>]*>(.*?)</text>', cap_resp.text, flags=re.DOTALL)
                        transcript = ' '.join(html.unescape(re.sub(r'\s+', ' ', c)).strip() for c in chunks if c.strip())
                except Exception:
                    pass

        if not title and not transcript:
            return None
        content = '\n'.join(p for p in [
            f'视频标题：{title}' if title else '',
            f'频道：{author}' if author else '',
            f'互动数据：{metrics}' if metrics else '',
            f'字幕口播：\n{transcript[:2800]}' if transcript else '',
            f'视频简介：\n{desc[:1000]}' if desc else '',
        ] if p)
        return {
            'id': _id(watch_url, title or vid),
            'title': (title or watch_url)[:160],
            'url': watch_url,
            'platform': 'youtube',
            'platform_label': 'YouTube',
            'snippet': (transcript or desc or metrics)[:360],
            'content': content[:4000],
            'published_at': '',
            'score': 1.0,
            'metrics': (metrics + (' · 含字幕口播' if transcript else '')).strip(' ·'),
            'provider': 'youtube_captions' if transcript else 'youtube_meta',
        }

    return None
