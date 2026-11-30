"""From hot items to a chosen topic: the inspiration basket, divergence into topic cards, and the chosen topic every video
starts from (services/studio/hotwall.py has the hot items).

- Basket: up to MAX_BASKET hot items per account (a snapshot of each, checked here).
- Ideas: the basket (or one hot item) → the daily-topics skill → topic cards whose evidence is those items (paid, capped
  per day), kept as a topic feed with trigger basket / single and the items as its sources.
- Chosen topics: from a card, typed in (「我已经有选题」), or from an article. A chosen topic carries its title, angle,
  notes, the hot items behind it, a research brief (its facts become the course's evidence pack) and an optional
  formula; creating a course with it links the two."""
import re
import uuid
from datetime import date

from psycopg.types.json import Jsonb

from services.projects.store import StoreError
from services.studio.hotwall import SOURCES
from services.studio.topics import TopicFeeds, generate, samples_to_evidence
from services.workflow.content_skills import skill

MAX_BASKET = 8
IDEAS_PER_DAY = 20
MAX_ARTICLE = 25000


def _text(value, limit, name, *, allow_empty=False):
    if value is None and allow_empty: return ''
    if not isinstance(value, str) or (not value.strip() and not allow_empty) or len(value.strip()) > limit:
        raise StoreError('validation', f'{name}: 1–{limit} 字' if not allow_empty else f'{name}: 最多 {limit} 字')
    return value.strip()


def check_item(value):
    """A hot item as the page sends it back (a snapshot from the wall): fields, lengths, an https link."""
    if not isinstance(value, dict): raise StoreError('validation', 'item: object expected')
    if value.get('source') not in SOURCES: raise StoreError('validation', 'item.source: unknown')
    if not isinstance(value.get('id'), str) or not re.fullmatch(r'[0-9a-f]{16}', value['id']): raise StoreError('validation', 'item.id')
    url = value.get('url') or ''
    if url and (not isinstance(url, str) or not url.startswith('https://') or len(url) > 500): raise StoreError('validation', 'item.url: https only')
    heat = value.get('heat', 0)
    return {'id': value['id'], 'source': value['source'], 'title': _text(value.get('title'), 160, 'item.title'), 'url': url,
            'summary': _text(value.get('summary'), 240, 'item.summary', allow_empty=True), 'author': _text(value.get('author'), 60, 'item.author', allow_empty=True),
            'metrics': _text(value.get('metrics'), 80, 'item.metrics', allow_empty=True), 'heat': heat if type(heat) is int and heat >= 0 else 0,
            'published_at': _text(value.get('published_at'), 25, 'item.published_at', allow_empty=True),
            'via': value.get('via') if value.get('via') in ('api', 'search') else 'search'}


def items_to_evidence(items):
    return samples_to_evidence([{'url': i['url'], 'title': i['title'], 'snippet': i['summary'], 'metrics': i['metrics'],
                                 'platform_label': SOURCES[i['source']]['label']} for i in items])


def _cut(text, limit):
    text = (text or '').strip()
    return text if len(text) <= limit else text[:limit - 1] + '…'


def card_to_research(card, evidence):
    """A topic card as a research brief (the same shape and limits as services/workflow/research.check_brief)."""
    used = [e for e in evidence if e['id'] in card['evidence']]
    sources, seen = [], set()
    for e in used:
        s = e.get('source') or {}
        key = s.get('url') or s.get('title')
        if not key or key in seen: continue
        seen.add(key)
        sources.append({'title': _cut(s.get('title') or '参考素材', 160), 'platform_label': _cut(s.get('platform_label') or '网页', 30), 'url': s.get('url') or ''})
    return {'facts': [_cut(e['text'], 160) for e in used[:8]], 'hooks': [_cut(card['hook'], 120)], 'pain_points': [_cut(card['pain_point'], 120)],
            'pacing': _cut(f'核心判断：{card["judgement"]}。差异化角度：{card["angle"]}', 300), 'viral_style': 'balanced', 'sources': sources[:5]}


def items_to_research(items, title):
    evidence = items_to_evidence(items)
    if not evidence: return None
    return {'facts': [_cut(e['text'], 160) for e in evidence[:8]], 'hooks': [], 'pain_points': [],
            'pacing': _cut(f'选题：{title}。依据挑选的热点展开。', 300), 'viral_style': 'balanced',
            'sources': [{'title': _cut(e['source'].get('title') or '参考素材', 160), 'platform_label': _cut(e['source'].get('platform_label') or '网页', 30),
                         'url': e['source'].get('url') or ''} for e in evidence[:5]]}


class Studio:
    def __init__(self, store):
        self.store = store

    # Basket --------------------------------------------------------------------------------------------------------
    def basket(self, owner_id):
        with self.store.connection() as conn:
            rows = conn.execute('SELECT item FROM inspiration_items WHERE owner_id=%s ORDER BY created_at', [owner_id]).fetchall()
        return {'items': [r['item'] for r in rows], 'max': MAX_BASKET}

    def add(self, owner_id, item):
        if not owner_id: raise StoreError('unauthorized', '请先登录')
        item = check_item(item)
        with self.store.connection() as conn:
            count = conn.execute('SELECT count(*) AS n FROM inspiration_items WHERE owner_id=%s', [owner_id]).fetchone()['n']
            exists = conn.execute('SELECT 1 FROM inspiration_items WHERE owner_id=%s AND item_id=%s', [owner_id, item['id']]).fetchone()
            if not exists and count >= MAX_BASKET: raise StoreError('validation', f'灵感篮最多放 {MAX_BASKET} 条，先移出一些')
            conn.execute('''INSERT INTO inspiration_items(owner_id, item_id, item) VALUES (%s,%s,%s)
                ON CONFLICT (owner_id, item_id) DO UPDATE SET item=EXCLUDED.item''', [owner_id, item['id'], Jsonb(item)])
        return self.basket(owner_id)

    def remove(self, owner_id, item_id):
        with self.store.connection() as conn:
            if item_id == '*': conn.execute('DELETE FROM inspiration_items WHERE owner_id=%s', [owner_id])
            else: conn.execute('DELETE FROM inspiration_items WHERE owner_id=%s AND item_id=%s', [owner_id, item_id])
        return self.basket(owner_id)

    # Ideas ---------------------------------------------------------------------------------------------------------
    def ideas_left(self, owner_id):
        with self.store.connection() as conn:
            used = conn.execute("SELECT count(*) AS n FROM topic_feeds WHERE owner_id IS NOT DISTINCT FROM %s AND day=%s AND trigger IN ('basket','single')",
                                [owner_id, date.today()]).fetchone()['n']
        return max(0, IDEAS_PER_DAY - used)

    def ideas(self, owner_id, llm, client, *, item_ids=None, item=None, label='', persona=None):
        """Diverge: the chosen basket items (4–6 cards) or one hot item (3 cards). Paid: one model call."""
        if item is not None:
            items, trigger, count = [check_item(item)], 'single', (3, 3)
        else:
            basket = {i['id']: i for i in self.basket(owner_id)['items']}
            ids = list(dict.fromkeys(item_ids or basket))
            items = [basket[i] for i in ids if i in basket]
            if not items: raise StoreError('validation', '灵感篮是空的：先从热点墙收几条进来')
            trigger, count = 'basket', ((3, 4) if len(items) == 1 else (4, 6))
        if self.ideas_left(owner_id) <= 0: raise StoreError('rate_limit', f'今天已发散 {IDEAS_PER_DAY} 次，明天再试')
        evidence = items_to_evidence(items)
        keywords = [_cut(label, 20)] if label else ['挑选的热点']
        result = generate(llm, client, keywords, evidence, persona, owner_id, count=count, picked=True, kind='studio_ideas')
        row = {'id': uuid.uuid4(), 'owner_id': owner_id, 'day': date.today(), 'trigger': trigger, 'keywords': keywords, 'cards': result['cards'],
               'findings': result['findings'] + [f'（不足以下结论）{u}' for u in result['unknowns']], 'evidence': evidence,
               'skill': skill('daily-topics').stamp(), 'sources': items}
        with self.store.connection() as conn:
            saved = conn.execute('''INSERT INTO topic_feeds(id, owner_id, day, trigger, keywords, cards, findings, evidence, skill, sources)
                VALUES (%(id)s,%(owner_id)s,%(day)s,%(trigger)s,%(keywords)s,%(cards)s,%(findings)s,%(evidence)s,%(skill)s,%(sources)s) RETURNING *''',
                {**row, **{k: Jsonb(row[k]) for k in ('keywords', 'cards', 'findings', 'evidence', 'skill', 'sources')}}).fetchone()
        return {**TopicFeeds._public(saved), 'sources': saved['sources'], 'ideas_left': self.ideas_left(owner_id)}

    # Chosen topics -------------------------------------------------------------------------------------------------
    @staticmethod
    def _chosen(row, project_title=None):
        return {'id': str(row['id']), 'origin': row['origin'], 'title': row['title'], 'angle': row['angle'], 'notes': row['notes'],
                'sources': row['sources'], 'research': row['research'], 'formula': row['formula'],
                'article': {'title': row['article'].get('title', ''), 'length': len(row['article'].get('text', ''))} if row['article'] else None,
                'project_id': str(row['project_id']) if row['project_id'] else None, 'project_title': project_title,
                'created_at': row['created_at'].isoformat()}

    def _insert(self, owner_id, **fields):
        if not owner_id: raise StoreError('unauthorized', '请先登录')
        with self.store.connection() as conn:
            row = conn.execute('''INSERT INTO chosen_topics(id, owner_id, origin, title, angle, notes, sources, research, formula, article)
                VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *''',
                [uuid.uuid4(), owner_id, fields['origin'], fields['title'], fields.get('angle', ''), fields.get('notes', ''), Jsonb(fields.get('sources') or []),
                 Jsonb(fields['research']) if fields.get('research') else None, Jsonb(fields['formula']) if fields.get('formula') else None,
                 Jsonb(fields['article']) if fields.get('article') else None]).fetchone()
        return self._chosen(row)

    def choose_card(self, owner_id, feed_id, index, formula=None):
        with self.store.connection() as conn:
            feed = conn.execute('SELECT * FROM topic_feeds WHERE id=%s', [feed_id]).fetchone()
        if not feed or (feed['owner_id'] and str(feed['owner_id']) != str(owner_id)): raise StoreError('not_found', '选题卡不存在')
        if type(index) is not int or not 0 <= index < len(feed['cards']): raise StoreError('not_found', '选题卡不存在')
        card = feed['cards'][index]
        urls = {(e.get('source') or {}).get('url') for e in feed['evidence'] if e['id'] in card['evidence']}
        sources = [s for s in (feed.get('sources') or []) if s.get('url') in urls]
        return self._insert(owner_id, origin='card', title=_cut(card['title'], 80), angle=_cut(card['angle'], 120),
                            notes=_cut(f'{card["judgement"]}。面向{card["audience"]}；角度：{card["angle"]}', 300), sources=sources,
                            research=card_to_research(card, feed['evidence']), formula=self._formula(formula))

    def choose_manual(self, owner_id, title, notes='', item_ids=None, formula=None):
        title = _text(title, 80, '选题')
        notes = _text(notes, 300, '补充想法', allow_empty=True)
        basket = {i['id']: i for i in self.basket(owner_id)['items']}
        items = [basket[i] for i in (item_ids or []) if i in basket]
        return self._insert(owner_id, origin='manual', title=title, notes=notes, sources=items, research=items_to_research(items, title) if items else None,
                            formula=self._formula(formula))

    def choose_article(self, owner_id, title, text):
        text = _text(text, MAX_ARTICLE, '文章')
        if len(text) < 20: raise StoreError('validation', '文章至少 20 字')
        title = _text(title, 80, '选题', allow_empty=True) or _cut(text.splitlines()[0], 80)
        return self._insert(owner_id, origin='article', title=title, notes='从文章开始：按文章内容改写成视频文稿', article={'title': title, 'text': text})

    @staticmethod
    def _formula(formula):
        if not formula: return None
        from services.studio.breakdowns import check_formula
        try: return check_formula(formula)
        except ValueError as problem: raise StoreError('validation', str(problem)) from None

    def chosen(self, owner_id, limit=50):
        with self.store.connection() as conn:
            rows = conn.execute('''SELECT c.*, p.title AS project_title FROM chosen_topics c LEFT JOIN projects p ON p.id=c.project_id
                WHERE c.owner_id IS NOT DISTINCT FROM %s ORDER BY c.created_at DESC LIMIT %s''', [owner_id, limit]).fetchall()
        return {'topics': [self._chosen(r, r['project_title']) for r in rows]}

    def get(self, owner_id, topic_id, *, with_article=False):
        with self.store.connection() as conn:
            row = conn.execute('SELECT c.*, p.title AS project_title FROM chosen_topics c LEFT JOIN projects p ON p.id=c.project_id WHERE c.id=%s', [topic_id]).fetchone()
        if not row or (row['owner_id'] and str(row['owner_id']) != str(owner_id)) or (not row['owner_id'] and owner_id): raise StoreError('not_found', '选题不存在')
        out = self._chosen(row, row['project_title'])
        if with_article and row['article']: out['article'] = row['article']
        return out
