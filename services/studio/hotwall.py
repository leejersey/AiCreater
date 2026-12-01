"""热点墙: what is hot right now on X, 抖音, GitHub, YouTube (and B站 / Hacker News), by type (AI by default), so a topic
starts from what people are talking about instead of a keyword the person already had.

Each source is fetched on its own (a failing or unconfigured source never blocks the others) and cached for everyone
for CACHE_SECONDS per source × type × window × keywords. Sources fall back when a key is missing:
- GitHub: the public search API (GITHUB_TOKEN optional, raises the rate limit) — new repositories by stars;
- YouTube: the Data API with YOUTUBE_API_KEY, otherwise a Tavily search of youtube.com (marked as search results);
- X: a Tavily search of x.com (the official API is paid; marked as search results);
- 抖音: TikHub with TIKHUB_API_KEY, otherwise `needs_config`;
- B站: the public popular list (not by type); Hacker News: the Algolia search API by the type's English terms.
External text is shown and used as evidence only, never followed as instructions; requests go through pinned_get /
pinned_post (HTTPS, public addresses only)."""
import hashlib
import html
import os
import re
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

import httpx
from psycopg.types.json import Jsonb

from services.projects.store import StoreError
from services.workflow.destination import pinned_get, pinned_post

CACHE_SECONDS = 2 * 3600
REFRESHES_PER_DAY = 10
PER_SOURCE = 15
WINDOWS = {'day': 1, 'week': 7}
_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

SOURCES = {
    'x': {'label': 'X'},
    'douyin': {'label': '抖音'},
    'github': {'label': 'GitHub'},
    'youtube': {'label': 'YouTube'},
    'bilibili': {'label': 'B站热门'},
    'hackernews': {'label': 'Hacker News'},
}
MAIN_SOURCES = ('x', 'douyin', 'github', 'youtube')

# How each type is asked for: Chinese terms (抖音 / B站), English terms (X / YouTube / Hacker News), GitHub keywords.
CATEGORIES = {
    'ai': {'label': 'AI', 'zh': ['AI', '大模型', 'AI Agent'], 'en': ['AI agent', 'LLM', 'OpenAI'], 'github': ['llm', 'ai-agent', 'rag', 'mcp']},
    'code': {'label': '编程', 'zh': ['编程', '程序员', '开发工具'], 'en': ['programming', 'developer tools', 'open source'], 'github': ['cli', 'framework', 'developer-tools']},
    'product': {'label': '产品', 'zh': ['新产品', '产品设计', 'App 推荐'], 'en': ['product launch', 'new app', 'product design'], 'github': ['app', 'saas', 'self-hosted']},
    'business': {'label': '商业', 'zh': ['创业', '商业模式', '融资'], 'en': ['startup', 'business model', 'funding'], 'github': ['startup', 'fintech', 'ecommerce']},
    'science': {'label': '科普', 'zh': ['科普', '冷知识', '科学'], 'en': ['science explained', 'physics', 'biology'], 'github': ['science', 'education', 'physics']},
}


def _text(value, limit):
    value = html.unescape(re.sub(r'<[^>]+>', ' ', str(value or '')))
    return re.sub(r'\s+', ' ', value).strip()[:limit]


def _num(n):
    try: v = int(n or 0)
    except (TypeError, ValueError): return '0'
    return f'{v / 10000:.1f}万' if v >= 10000 else str(v)


def _item(source, title, url, *, summary='', author='', metrics='', heat=0, published_at='', via='api'):
    url = (url or '').strip()[:500]
    title = _text(title, 160)
    return {'id': hashlib.sha256(f'{source}|{url or title}'.encode()).hexdigest()[:16], 'source': source, 'title': title, 'url': url,
            'summary': _text(summary, 240), 'author': _text(author, 60), 'metrics': _text(metrics, 80), 'heat': int(heat or 0),
            'published_at': (published_at or '')[:25], 'via': via}


def terms_for(category, keywords=(), query=''):
    """(zh, en, github) terms for a type; 「我的领域」 uses the account's keywords, a query replaces everything."""
    if query:
        words = [w for w in re.split(r'[,，、\s]+', query) if w][:4] or [query]
        return words, words, words
    if category == 'mine':
        words = list(keywords)[:4]
        if not words: raise StoreError('validation', '还没有填写「我的领域」关键词')
        return words, words, words
    if category not in CATEGORIES: raise StoreError('validation', 'unknown category')
    c = CATEGORIES[category]
    return c['zh'], c['en'], c['github']


# Sources ----------------------------------------------------------------------------------------------------------
def _since(window):
    return datetime.now(timezone.utc) - timedelta(days=WINDOWS[window])


def fetch_github(terms, window, client, env):
    since = _since(window).strftime('%Y-%m-%d')
    words = ' OR '.join(t.replace(' ', '-') for t in terms[:5])
    url = f'https://api.github.com/search/repositories?q={quote(f"{words} created:>{since}")}&sort=stars&order=desc&per_page={PER_SOURCE}'
    headers = {'User-Agent': _UA, 'Accept': 'application/vnd.github+json'}
    token = (env.get('GITHUB_TOKEN') or '').strip()
    if token: headers['Authorization'] = 'Bearer ' + token
    resp = pinned_get(client, url, headers=headers, stage='research', env=env)
    if resp.status_code == 403: raise RuntimeError('GitHub 搜索频率受限，稍后再试（配置 GITHUB_TOKEN 可以放宽）')
    if resp.status_code != 200: raise RuntimeError(f'GitHub 返回 {resp.status_code}')
    out = []
    for repo in resp.json().get('items') or []:
        stars, lang = int(repo.get('stargazers_count') or 0), repo.get('language') or ''
        out.append(_item('github', repo.get('full_name'), repo.get('html_url'), summary=repo.get('description') or '',
                         author=(repo.get('owner') or {}).get('login') or '', metrics=f'★ {_num(stars)}' + (f' · {lang}' if lang else ''),
                         heat=stars, published_at=repo.get('created_at') or ''))
    return out, 'api'


def _tavily(query, domains, window, client, env):
    key = (env.get('TAVILY_API_KEY') or '').strip()
    if not key: return None
    resp = pinned_post(client, 'https://api.tavily.com/search', headers={'Content-Type': 'application/json'}, stage='research', env=env,
                       json={'api_key': key, 'query': query, 'search_depth': 'basic', 'topic': 'general', 'time_range': window,
                             'max_results': PER_SOURCE, 'include_domains': domains, 'include_answer': False})
    if resp.status_code != 200: raise RuntimeError(f'检索服务返回 {resp.status_code}')
    return resp.json().get('results') or []


def fetch_youtube(terms, window, client, env):
    key = (env.get('YOUTUBE_API_KEY') or '').strip()
    if key:
        after = _since(window).strftime('%Y-%m-%dT%H:%M:%SZ')
        q = ' | '.join(terms[:3])
        resp = pinned_get(client, f'https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&order=viewCount&maxResults={PER_SOURCE}'
                          f'&publishedAfter={after}&q={quote(q)}&key={quote(key)}', stage='research', env=env)
        if resp.status_code != 200: raise RuntimeError(f'YouTube 返回 {resp.status_code}')
        rows = [r for r in resp.json().get('items') or [] if (r.get('id') or {}).get('videoId')]
        ids = ','.join(r['id']['videoId'] for r in rows)
        stats = {}
        if ids:
            more = pinned_get(client, f'https://www.googleapis.com/youtube/v3/videos?part=statistics&id={ids}&key={quote(key)}', stage='research', env=env)
            if more.status_code == 200: stats = {v['id']: v.get('statistics') or {} for v in more.json().get('items') or []}
        out = []
        for r in rows:
            vid, sn = r['id']['videoId'], r.get('snippet') or {}
            views = int((stats.get(vid) or {}).get('viewCount') or 0)
            out.append(_item('youtube', sn.get('title'), f'https://www.youtube.com/watch?v={vid}', summary=sn.get('description') or '',
                             author=sn.get('channelTitle') or '', metrics=f'播放 {_num(views)}' if views else '', heat=views, published_at=sn.get('publishedAt') or ''))
        return out, 'api'
    rows = _tavily(' OR '.join(terms[:3]), ['youtube.com'], window, client, env)
    if rows is None: return None, 'needs_config'
    return [_item('youtube', r.get('title'), r.get('url'), summary=r.get('content') or '', published_at=r.get('published_date') or '',
                  heat=int(float(r.get('score') or 0) * 1000), via='search') for r in rows if '/watch' in (r.get('url') or '') or '/shorts/' in (r.get('url') or '')], 'search'


def fetch_x(terms, window, client, env):
    rows = _tavily(' OR '.join(terms[:3]), ['x.com', 'twitter.com'], window, client, env)
    if rows is None: return None, 'needs_config'
    out = []
    for r in rows:
        url = r.get('url') or ''
        if '/status/' not in url: continue
        author = re.search(r'(?:x|twitter)\.com/([^/]+)/status', url)
        title, content = x_post_title(r.get('title') or '', r.get('content') or '')
        out.append(_item('x', title, url, summary=content, author='@' + author.group(1) if author else '',
                         published_at=r.get('published_date') or '', heat=int(float(r.get('score') or 0) * 1000), via='search'))
    return out, 'search'


def x_post_title(title, content):
    """A search result's page title is 「Name on X: "post…" / X」: keep the post (or the content when the title is only
    the name), and keep the content as the summary unless it just repeats the title."""
    m = re.match(r'^(.*?) on (?:X|Twitter): ["“](.*?)["”]?(?:\s*/\s*(?:X|Twitter))?$', title.strip(), re.S)
    post = m.group(2).strip() if m else '' if re.match(r'^.*? on (?:X|Twitter)$', title.strip()) else title.strip()
    if not post: post = content.strip()
    summary = '' if content.strip().startswith(post[:40]) else content
    return post, summary


def fetch_douyin(terms, window, client, env):
    key = (env.get('TIKHUB_API_KEY') or '').strip()
    if not key: return None, 'needs_config'
    from services.workflow.social_providers import TIKHUB_BASE, _parse_douyin_aweme, _tikhub_headers
    out = []
    for term in terms[:2]:
        resp = pinned_get(client, f'{TIKHUB_BASE}/api/v1/douyin/app/v3/fetch_general_search_result?keyword={quote(term)}&count=10&sort_type=1'
                          f'&publish_time={"1" if window == "day" else "7"}', headers=_tikhub_headers(key), stage='research', env=env)
        if resp.status_code != 200: raise RuntimeError(f'TikHub 返回 {resp.status_code}')
        for row in ((resp.json().get('data') or {}).get('data')) or []:
            aweme = row.get('aweme_info') if isinstance(row, dict) else None
            parsed = _parse_douyin_aweme(aweme) if isinstance(aweme, dict) else None
            if not parsed: continue
            likes = int(((aweme.get('statistics') or {}).get('digg_count')) or 0)
            out.append(_item('douyin', parsed['title'], parsed['url'], summary=parsed['snippet'], author=(aweme.get('author') or {}).get('nickname') or '',
                             metrics=parsed['metrics'], heat=likes))
    return out, 'api'


def fetch_bilibili(terms, window, client, env):
    resp = pinned_get(client, f'https://api.bilibili.com/x/web-interface/popular?ps={PER_SOURCE}&pn=1',
                      headers={'User-Agent': _UA, 'Referer': 'https://www.bilibili.com/'}, stage='research', env=env)
    if resp.status_code != 200: raise RuntimeError(f'B站返回 {resp.status_code}')
    out = []
    for raw in ((resp.json().get('data') or {}).get('list')) or []:
        bvid, stat = raw.get('bvid') or '', raw.get('stat') or {}
        out.append(_item('bilibili', raw.get('title'), f'https://www.bilibili.com/video/{bvid}' if bvid else '', summary=raw.get('desc') or '',
                         author=(raw.get('owner') or {}).get('name') or '', metrics=f'播放 {_num(stat.get("view"))} · 点赞 {_num(stat.get("like"))}',
                         heat=int(stat.get('view') or 0)))
    return out, 'api'


def fetch_hackernews(terms, window, client, env):
    since = int(_since(window).timestamp())
    out, seen = [], set()
    for term in terms[:2]:
        resp = pinned_get(client, f'https://hn.algolia.com/api/v1/search?query={quote(term)}&tags=story&hitsPerPage={PER_SOURCE}'
                          f'&numericFilters={quote(f"created_at_i>{since},points>10")}', headers={'User-Agent': _UA}, stage='research', env=env)
        if resp.status_code != 200: raise RuntimeError(f'Hacker News 返回 {resp.status_code}')
        for hit in resp.json().get('hits') or []:
            if hit.get('objectID') in seen: continue
            seen.add(hit.get('objectID'))
            points, comments = int(hit.get('points') or 0), int(hit.get('num_comments') or 0)
            out.append(_item('hackernews', hit.get('title'), hit.get('url') or f'https://news.ycombinator.com/item?id={hit.get("objectID")}',
                             author=hit.get('author') or '', metrics=f'{points} points · {comments} comments', heat=points,
                             published_at=hit.get('created_at') or ''))
    return out, 'api'


FETCHERS = {'x': fetch_x, 'douyin': fetch_douyin, 'github': fetch_github, 'youtube': fetch_youtube, 'bilibili': fetch_bilibili, 'hackernews': fetch_hackernews}
NEEDS = {'x': '配置 TAVILY_API_KEY 后可见（X 官方接口付费，这里用检索结果）', 'douyin': '配置 TIKHUB_API_KEY 后可见（TikHub 按调用计费）',
         'youtube': '配置 YOUTUBE_API_KEY（免费配额）或 TAVILY_API_KEY 后可见'}


def searched(source, env):
    """Whether this source is answered by a paid search here (X always; YouTube without YOUTUBE_API_KEY)."""
    return source == 'x' or (source == 'youtube' and not (env.get('YOUTUBE_API_KEY') or '').strip())


def fetch(source, category, window, *, client, env=None, keywords=(), query=''):
    """One column: {status: ok | needs_config | error, via, items, message}. Never raises for a source's own failure."""
    env = os.environ if env is None else env
    if source not in FETCHERS: raise StoreError('validation', 'unknown source')
    if window not in WINDOWS: raise StoreError('validation', 'window must be day or week')
    zh, en, gh = terms_for(category, keywords, query)
    terms = {'douyin': zh, 'bilibili': zh, 'github': gh}.get(source, en)
    try:
        items, via = FETCHERS[source](terms, window, client, env)
    except (httpx.HTTPError, RuntimeError, ValueError, KeyError, TypeError) as problem:
        message = str(problem) if isinstance(problem, RuntimeError) else '暂时取不到，稍后重试'
        return {'status': 'error', 'via': None, 'items': [], 'message': message}
    if items is None: return {'status': 'needs_config', 'via': None, 'items': [], 'message': NEEDS.get(source, '需要配置')}
    unique, seen = [], set()
    for item in sorted(items, key=lambda i: -i['heat']):
        if not item['title'] or item['id'] in seen: continue
        seen.add(item['id']); unique.append(item)
    message = '全站热门，不按类型筛选' if source == 'bilibili' else '' if via == 'api' else '检索结果，不是实时热榜'
    return {'status': 'ok', 'via': via, 'items': unique[:PER_SOURCE], 'message': message}


class HotWall:
    def __init__(self, store):
        self.store = store

    @staticmethod
    def _key(source, category, window, keywords, query):
        scope = query.strip().lower() if query else ('|'.join(keywords) if category == 'mine' else '')
        return f'{source}|{category}|{window}|{scope}'

    def column(self, owner_id, source, category, window, *, query='', keywords=(), client_factory=None, force=False, load=False, env=None):
        """A cached column, fetched when missing or older than CACHE_SECONDS (or when forced by a refresh).

        A source answered by a paid search (X, and YouTube without its own key) is never fetched on its own: without a
        usable cache it comes back `not_loaded` (or the stale cache, marked stale) until the person asks (`load`)."""
        env = os.environ if env is None else env
        key = self._key(source, category, window, keywords, query)
        with self.store.connection() as conn:
            row = conn.execute('SELECT * FROM trend_cache WHERE key=%s', [key]).fetchone()
        fresh = row and (datetime.now(timezone.utc) - row['fetched_at']).total_seconds() < CACHE_SECONDS
        needs_fetch = not row or force or (not fresh) or row['status'] == 'error'
        if needs_fetch and searched(source, env) and not (force or load):
            if row and row['status'] == 'ok':
                return {**self._public(owner_id, source, row), 'stale': True}
            return {'source': source, 'label': SOURCES[source]['label'], 'status': 'not_loaded', 'via': 'search', 'items': [], 'fetched_at': None,
                    'message': '检索结果要消耗检索额度，点「加载」再取'}
        if needs_fetch:
            factory = client_factory or (lambda: httpx.Client(timeout=20, trust_env=False))
            with factory() as client:
                got = fetch(source, category, window, client=client, env=env, keywords=keywords, query=query)
            if got['via'] == 'search':
                with self.store.connection() as conn:
                    conn.execute("INSERT INTO search_calls(owner_id, provider, purpose) VALUES (%s,'tavily',%s)", [owner_id, f'hot:{source}'])
            with self.store.connection() as conn:
                row = conn.execute('''INSERT INTO trend_cache(key, source, category, time_window, status, via, items, message, fetched_at)
                    VALUES (%s,%s,%s,%s,%s,%s,%s,%s,now()) ON CONFLICT (key) DO UPDATE SET status=EXCLUDED.status, via=EXCLUDED.via,
                    items=EXCLUDED.items, message=EXCLUDED.message, fetched_at=now() RETURNING *''',
                    [key, source, category, window, got['status'], got['via'], Jsonb(got['items']), got['message']]).fetchone()
        return self._public(owner_id, source, row)

    def _public(self, owner_id, source, row):
        used = self.used_ids(owner_id)
        return {'source': source, 'label': SOURCES[source]['label'], 'status': row['status'], 'via': row['via'], 'message': row['message'],
                'items': [{**i, 'used': i['id'] in used} for i in row['items']], 'fetched_at': row['fetched_at'].isoformat()}

    def used_ids(self, owner_id):
        """Hot items already behind a chosen topic of this account (shown as 「已用过」)."""
        if not owner_id: return set()
        with self.store.connection() as conn:
            rows = conn.execute("SELECT jsonb_array_elements(sources)->>'id' AS id FROM chosen_topics WHERE owner_id=%s AND NOT archived", [owner_id]).fetchall()
        return {r['id'] for r in rows if r['id']}

    def refreshes_left(self, owner_id):
        with self.store.connection() as conn:
            used = conn.execute("SELECT count(*) AS n FROM trend_refreshes WHERE owner_id IS NOT DISTINCT FROM %s AND at > date_trunc('day', now())",
                                [owner_id]).fetchone()['n']
        return max(0, REFRESHES_PER_DAY - used)

    def refresh(self, owner_id):
        """Count a manual refresh (the page then asks each column with force); refused after REFRESHES_PER_DAY."""
        if self.refreshes_left(owner_id) <= 0: raise StoreError('rate_limit', f'今天已手动刷新 {REFRESHES_PER_DAY} 次，热点每 2 小时会自动更新')
        with self.store.connection() as conn:
            conn.execute('INSERT INTO trend_refreshes(owner_id) VALUES (%s)', [owner_id])
        return {'refreshes_left': self.refreshes_left(owner_id)}

    def meta(self, owner_id, keywords=(), env=None):
        env = os.environ if env is None else env
        configured = {'x': bool(env.get('TAVILY_API_KEY', '').strip()), 'douyin': bool(env.get('TIKHUB_API_KEY', '').strip()),
                      'github': True, 'youtube': bool(env.get('YOUTUBE_API_KEY', '').strip() or env.get('TAVILY_API_KEY', '').strip()),
                      'bilibili': True, 'hackernews': True}
        return {'sources': [{'id': k, 'label': v['label'], 'main': k in MAIN_SOURCES, 'configured': configured[k],
                             'via': 'api' if k in ('github', 'bilibili', 'hackernews') or (k == 'youtube' and env.get('YOUTUBE_API_KEY', '').strip()) or (k == 'douyin' and configured['douyin']) else 'search'}
                            for k, v in SOURCES.items()],
                'categories': [{'id': k, 'label': v['label']} for k, v in CATEGORIES.items()] + [{'id': 'mine', 'label': '我的领域'}],
                'windows': [{'id': 'day', 'label': '今天'}, {'id': 'week', 'label': '本周'}],
                'keywords': list(keywords), 'refreshes_left': self.refreshes_left(owner_id), 'cache_minutes': CACHE_SECONDS // 60}


def readme_excerpt(text, limit=360):
    """The opening of a README as plain text: badges, images, HTML, code fences and tables removed."""
    text = re.sub(r'```.*?```', ' ', text, flags=re.S)
    text = re.sub(r'!\[[^\]]*\]\([^)]*\)|<[^>]+>|\[!\[.*?\]\(.*?\)\]\(.*?\)', ' ', text)
    text = re.sub(r'\[([^\]]+)\]\([^)]*\)', r'\1', text)
    lines = [re.sub(r'^[#>*\-\s]+', '', l).strip() for l in text.splitlines() if l.count('|') < 2]
    return _text(' '.join(l for l in lines if l), limit)


def preview(store, url, *, client_factory=None, env=None):
    """More about one hot item: for a GitHub repository, the opening of its README (public API, cached 2 h)."""
    env = os.environ if env is None else env
    m = re.fullmatch(r'https://github\.com/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)/?', url or '')
    if not m: return {'readme': ''}
    key = f'preview|{m.group(1)}/{m.group(2)}'.lower()
    with store.connection() as conn:
        row = conn.execute('SELECT * FROM trend_cache WHERE key=%s', [key]).fetchone()
    if row and (datetime.now(timezone.utc) - row['fetched_at']).total_seconds() < CACHE_SECONDS:
        return {'readme': (row['items'] or [{}])[0].get('text', '')}
    headers = {'User-Agent': _UA, 'Accept': 'application/vnd.github.raw'}
    token = (env.get('GITHUB_TOKEN') or '').strip()
    if token: headers['Authorization'] = 'Bearer ' + token
    factory = client_factory or (lambda: httpx.Client(timeout=15, trust_env=False))
    try:
        with factory() as client:
            resp = pinned_get(client, f'https://api.github.com/repos/{m.group(1)}/{m.group(2)}/readme', headers=headers, stage='research', env=env)
        text = readme_excerpt(resp.text[:200_000]) if resp.status_code == 200 else ''
    except (httpx.HTTPError, ValueError):
        return {'readme': ''}
    with store.connection() as conn:
        conn.execute('''INSERT INTO trend_cache(key, source, category, time_window, status, via, items, message, fetched_at)
            VALUES (%s,'github','preview','-','ok','api',%s,'',now()) ON CONFLICT (key) DO UPDATE SET items=EXCLUDED.items, fetched_at=now()''',
                     [key, Jsonb([{'text': text}])])
    return {'readme': text}
