"""Video templates: the whole way a video is made, so a new topic can start from a proven one. Built-in templates are
packages/video-templates/<id>/template.json (with preview stills rendered from their example content); a creator's own
templates (saved from a viral formula, later from a recreated video) are rows in video_templates.

A template is a formula (the same structure the outline and the manuscript already follow), the layouts that draw each
of its steps, a theme and the pacing between chapters."""
import json
import re
import uuid
from functools import lru_cache

from psycopg.types.json import Jsonb

from services import themes
from services.projects.store import ROOT, StoreError, identifier
from services.visual import layouts

TEMPLATE_DIR = ROOT / 'packages/video-templates'
ID = re.compile(r'[a-z][a-z0-9-]{1,40}')
CATEGORIES = ('AI', '编程', '产品', '商业', '科普')
ANGLES = ('myth', 'compare', 'howto', 'explain', 'journey', 'news', 'list', 'case', 'trend', 'contrarian', 'qa', 'custom')
# The layouts a step of each role is usually drawn with, for templates saved from a formula (no layouts of their own).
ROLE_LAYOUTS = {'钩子': ['question', 'big-number', 'title-card'], '痛点': ['dialogue', 'question'], '冲突': ['compare', 'myth-fact'],
                '证据': ['bars', 'metrics', 'big-number'], '机制': ['flow', 'concept', 'steps'], '转折': ['myth-fact', 'quote'],
                '总结': ['summary', 'checklist', 'quote'], '行动引导': ['cta']}
MAX_OWN = 50


def check_spec(value, builtin=False):
    """A template within its limits: the formula as breakdowns.check_formula, layouts that exist (one list per step),
    a known theme. Built-in templates also carry example content that must fit each layout."""
    from services.studio.breakdowns import check_formula
    if not isinstance(value, dict): raise ValueError('template: object expected')
    formula = check_formula(value.get('formula'))
    steps = len(formula['steps'])
    picks = value.get('layouts')
    if not isinstance(picks, list) or len(picks) != steps: raise ValueError(f'layouts: one list per step ({steps})')
    for i, pick in enumerate(picks, 1):
        if not isinstance(pick, list) or not 1 <= len(pick) <= 3 or any(p not in layouts.ids() for p in pick):
            raise ValueError(f'layouts[{i}]: 1–3 known layouts')
    theme = value.get('theme') or themes.DEFAULT_THEME
    themes.require(theme)
    name = value.get('name') or formula['name']
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 20: raise ValueError('name: 1–20 characters')
    summary = value.get('summary') or formula['fits']
    if not isinstance(summary, str) or len(summary) > 60: raise ValueError('summary: up to 60 characters')
    categories = [c for c in value.get('categories') or [] if c in CATEGORIES]
    angle = value.get('angle') if value.get('angle') in ANGLES else 'custom'
    pacing = value.get('pacing') or {}
    transition = pacing.get('transition') if pacing.get('transition') in ('cut', 'crossfade') else 'crossfade'
    hold = pacing.get('hold_seconds', 0.5)
    if type(hold) not in (int, float) or not 0 <= hold <= 3: raise ValueError('pacing.hold_seconds: 0–3')
    duration = value.get('duration') or [sum(s['seconds'] for s in formula['steps'])] * 2
    if (not isinstance(duration, list) or len(duration) != 2 or any(type(d) is not int for d in duration)
            or not 15 <= duration[0] <= duration[1] <= 900): raise ValueError('duration: [min, max] seconds')
    out = {'name': name.strip(), 'summary': summary, 'categories': categories, 'angle': angle, 'duration': duration,
           'theme': theme, 'formula': formula, 'layouts': picks, 'pacing': {'transition': transition, 'hold_seconds': hold}}
    guide = value.get('guide')
    if guide is not None:
        if not isinstance(guide, str) or len(guide) > 600: raise ValueError('guide: up to 600 characters')
        out['guide'] = guide
    # The reference's look (ink, colors, stillness), so scenes made with this template are compared with it.
    look = value.get('look')
    if look is not None:
        if not isinstance(look, dict) or any(type(look.get(k)) not in (int, float) or not 0 <= look[k] <= (50 if k == 'colors' else 1) for k in ('ink', 'colors', 'still')):
            raise ValueError('look: {ink 0–1, colors 0–50, still 0–1}')
        out['look'] = {k: look[k] for k in ('ink', 'colors', 'still')}
    # Scene examples kept from a recreation: the source of a few drawn chapters, for agents to adapt (not to copy words).
    examples = value.get('examples')
    if examples is not None:
        if (not isinstance(examples, list) or len(examples) > 5 or any(not isinstance(e, dict) or type(e.get('chapter')) is not int
                or not isinstance(e.get('source'), str) or not 1 <= len(e['source']) <= 120_000 for e in examples)):
            raise ValueError('examples: up to 5 {chapter, source}')
        out['examples'] = [{'chapter': e['chapter'], 'source': e['source']} for e in examples]
    if builtin:
        example = value.get('example') or {}
        chapters = example.get('chapters')
        if not isinstance(chapters, list) or len(chapters) != steps or not isinstance(example.get('title'), str):
            raise ValueError('example: a title and one chapter per step')
        checked = []
        for i, (chapter, pick) in enumerate(zip(chapters, picks), 1):
            if chapter.get('layout') not in pick: raise ValueError(f'example[{i}]: layout must be one of the step\'s')
            try: checked.append({'layout': chapter['layout'], 'content': layouts.check_content(chapter['layout'], chapter.get('content'))})
            except ValueError as problem: raise ValueError(f'example[{i}]: {problem}') from None
        out['example'] = {'title': example['title'], 'chapters': checked}
    return out


@lru_cache(maxsize=None)
def builtin():
    out = {}
    for path in sorted(TEMPLATE_DIR.glob('*/template.json')):
        template_id = path.parent.name
        if not ID.fullmatch(template_id): continue
        value = json.loads(path.read_text(encoding='utf-8'))
        if value.get('id') != template_id: raise ValueError(f'template {template_id}: id must match the folder')
        out[template_id] = {'id': template_id, **check_spec(value, builtin=True)}
    return out


def previews(template_id):
    """The rendered preview stills of a built-in template (scripts/templates-preview.ts), in chapter order."""
    directory = TEMPLATE_DIR / template_id / 'preview'
    return sorted(p.name for p in directory.glob('*.jpg')) if directory.is_dir() else []


def preview_file(template_id, name):
    if template_id not in builtin() or not re.fullmatch(r'\d{2}\.jpg', name or ''): raise StoreError('not_found', '没有这张预览图')
    path = TEMPLATE_DIR / template_id / 'preview' / name
    if not path.is_file(): raise StoreError('not_found', '没有这张预览图')
    return path


def _public_builtin(t):
    return {**{k: v for k, v in t.items() if k != 'example'}, 'builtin': True, 'example_title': t['example']['title'],
            'previews': [f'/api/templates/{t["id"]}/preview/{name}' for name in previews(t['id'])]}


class Templates:
    def __init__(self, store):
        self.store = store

    @staticmethod
    def _public_own(row, viewer=None):
        spec = {k: v for k, v in row['spec'].items() if k != 'examples'}
        return {'id': str(row['id']), **spec, 'builtin': False, 'source': row['source'], 'previews': [],
                'examples': len(row['spec'].get('examples') or []), 'creator': row.get('username'),
                'mine': viewer is not None and str(row['owner_id']) == str(viewer), 'created_at': row['created_at'].isoformat()}

    def list(self, owner_id):
        """Built-in templates, the viewer's own, and everyone else's (the library is shared; only the creator deletes)."""
        with self.store.connection() as conn:
            rows = conn.execute('''SELECT t.*, u.username FROM video_templates t LEFT JOIN users u ON u.id=t.owner_id
                ORDER BY t.created_at DESC LIMIT 300''').fetchall()
        mine = [self._public_own(r, owner_id) for r in rows if owner_id and str(r['owner_id']) == str(owner_id)]
        shared = [self._public_own(r, owner_id) for r in rows if not (owner_id and str(r['owner_id']) == str(owner_id))]
        return {'templates': [_public_builtin(t) for t in builtin().values()], 'own': mine, 'shared': shared,
                'layouts': layouts.catalog(), 'categories': list(CATEGORIES)}

    def get(self, owner_id, template_id):
        """A built-in template by its id, or one of the owner's own by its uuid; full spec (with example for built-ins)."""
        if template_id in builtin():
            t = builtin()[template_id]
            return {**_public_builtin(t), 'example': t['example']}
        try: key = identifier(template_id)
        except StoreError: raise StoreError('not_found', '模版不存在') from None
        with self.store.connection() as conn:
            row = conn.execute('SELECT t.*, u.username FROM video_templates t LEFT JOIN users u ON u.id=t.owner_id WHERE t.id=%s', [key]).fetchone()
        if row is None: raise StoreError('not_found', '模版不存在')
        return {**self._public_own(row, owner_id), 'examples': row['spec'].get('examples') or []}

    def examples(self):
        """Every shared template that carries scene examples, with them (for agents' skills/library/)."""
        with self.store.connection() as conn:
            rows = conn.execute('''SELECT t.*, u.username FROM video_templates t LEFT JOIN users u ON u.id=t.owner_id
                WHERE jsonb_array_length(COALESCE(t.spec->'examples','[]'::jsonb)) > 0 ORDER BY t.created_at DESC LIMIT 50''').fetchall()
        return [{**self._public_own(r), 'examples': r['spec']['examples']} for r in rows]

    def save(self, owner_id, spec, source='formula'):
        """Saves a template of the owner's own. From a formula alone, each step gets its role's usual layouts."""
        if not owner_id: raise StoreError('validation', '请先登录')
        if isinstance(spec, dict) and 'layouts' not in spec and isinstance(spec.get('formula'), dict):
            steps = spec['formula'].get('steps') or []
            spec = {**spec, 'layouts': [ROLE_LAYOUTS.get(s.get('role') if isinstance(s, dict) else None, ['title-card']) for s in steps]}
        try: spec = check_spec(spec)
        except ValueError as problem: raise StoreError('validation', f'模版不合格：{problem}') from None
        with self.store.connection() as conn:
            count = conn.execute('SELECT count(*) AS n FROM video_templates WHERE owner_id=%s', [owner_id]).fetchone()['n']
            if count >= MAX_OWN: raise StoreError('validation', f'最多保存 {MAX_OWN} 个模版，请先删除不用的')
            row = conn.execute('INSERT INTO video_templates (id, owner_id, source, spec) VALUES (%s,%s,%s,%s) RETURNING *',
                               [str(uuid.uuid4()), owner_id, source, Jsonb(spec)]).fetchone()
        return self._public_own(row, owner_id)

    def delete(self, owner_id, template_id):
        try: key = identifier(template_id)
        except StoreError: raise StoreError('not_found', '模版不存在') from None
        with self.store.connection() as conn:
            row = conn.execute('SELECT owner_id FROM video_templates WHERE id=%s', [key]).fetchone()
            if row is None: raise StoreError('not_found', '模版不存在')
            if str(row['owner_id']) != str(owner_id): raise StoreError('forbidden', '只有创建者可以删除这个模版')
            conn.execute('DELETE FROM video_templates WHERE id=%s', [key])
        return {'deleted': template_id}

    def snapshot(self, owner_id, template_id):
        """What a project keeps of its template: enough to draw it later even if the template is deleted."""
        t = self.get(owner_id, template_id)
        return {'id': t['id'], 'name': t['name'], 'builtin': t['builtin'], 'formula': t['formula'], 'layouts': t['layouts'],
                'theme': t['theme'], 'pacing': t['pacing'], **({'look': t['look']} if t.get('look') else {})}
