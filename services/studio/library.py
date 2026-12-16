"""风格库: themes and scene examples everyone shares, built up by recreating reference videos.

A recreation's theme is a draft (id draft-<first 8 of the project id>) that its project renders with while the agent
works on it; the person saves it to the library (id lib-<random>), where every video can pick it. The renderer's rules
(scripts/theme-check.ts → packages/scene-themes) validate a theme before it is stored, so a library theme renders like a
built-in one. `use(store)` connects the store; services.themes reads library themes through `theme(id)`."""
import json
import re
import secrets
import subprocess
import tempfile
from pathlib import Path

from psycopg.types.json import Jsonb

from services.projects.store import ROOT, StoreError, identifier

_store = None
DRAFT = re.compile(r'draft-[a-z0-9]{8}')
LIBRARY = re.compile(r'lib-[a-z0-9]{8}')
MAX_LIBRARY = 200


def use(store):
    """Connect the shared library (called when a store is initialized)."""
    global _store
    _store = store


def connected():
    return _store is not None


def is_library_id(theme_id):
    return isinstance(theme_id, str) and bool(DRAFT.fullmatch(theme_id) or LIBRARY.fullmatch(theme_id))


def theme(theme_id):
    """A library or draft theme's JSON, or None."""
    if _store is None or not is_library_id(theme_id): return None
    with _store.connection() as conn:
        row = conn.execute('SELECT theme FROM scene_themes WHERE id=%s', [theme_id]).fetchone()
    return row['theme'] if row else None


def themes():
    """The saved (not draft) themes, newest first, with their creator."""
    if _store is None: return []
    with _store.connection() as conn:
        rows = conn.execute('''SELECT t.id, t.theme, t.owner_id, u.username FROM scene_themes t LEFT JOIN users u ON u.id=t.owner_id
            WHERE NOT t.draft ORDER BY t.created_at DESC LIMIT %s''', [MAX_LIBRARY]).fetchall()
    return [{**r['theme'], '_creator': r['username'], '_owner': str(r['owner_id']) if r['owner_id'] else None} for r in rows]


def validate(value):
    """The theme as the renderer reads it, or StoreError with the rule it broke."""
    if not isinstance(value, dict): raise StoreError('validation', '主题须为 JSON 对象')
    with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False, encoding='utf-8') as f:
        json.dump(value, f, ensure_ascii=False); path = Path(f.name)
    try:
        done = subprocess.run([str(ROOT / 'node_modules/.bin/tsx'), str(ROOT / 'scripts/theme-check.ts'), str(path)],
                              cwd=ROOT, capture_output=True, text=True, timeout=60)
    except subprocess.TimeoutExpired: raise StoreError('validation', '主题检查超时') from None
    finally: path.unlink(missing_ok=True)
    try: result = json.loads((done.stdout or '').strip().splitlines()[-1])
    except (IndexError, ValueError): raise StoreError('validation', '主题检查没能运行：' + (done.stderr or '')[-300:]) from None
    if not result.get('ok'): raise StoreError('validation', f"主题不合格：{result.get('error')}")
    return result


def draft_id(project_id):
    return 'draft-' + str(identifier(project_id)).replace('-', '')[:8]


def save_draft(owner_id, project_id, value):
    """Checks the theme a recreation proposes and keeps it as the project's draft (replacing an earlier one)."""
    tid = draft_id(project_id)
    candidate = {**value, 'id': tid} if isinstance(value, dict) else value
    result = validate(candidate)
    with _store.connection() as conn:
        conn.execute('''INSERT INTO scene_themes (id, owner_id, project_id, draft, theme) VALUES (%s,%s,%s,true,%s)
            ON CONFLICT (id) DO UPDATE SET theme=EXCLUDED.theme, updated_at=now()''',
                     [tid, owner_id, str(identifier(project_id)), Jsonb(candidate)])
    return {'id': tid, 'contrast': result['contrast']}


def publish(owner_id, project_id, name, description=None):
    """Saves a project's draft theme to the shared library under a new id and the given name."""
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 20: raise StoreError('validation', '主题名需 1–20 个字')
    draft = theme(draft_id(project_id))
    if draft is None: raise StoreError('not_ready', '这个复刻还没有主题草稿，先让 Agent 用 check_theme 生成')
    with _store.connection() as conn:
        if conn.execute('SELECT count(*) AS n FROM scene_themes WHERE NOT draft').fetchone()['n'] >= MAX_LIBRARY:
            raise StoreError('validation', f'风格库最多 {MAX_LIBRARY} 个主题，请先删除不用的')
    tid = 'lib-' + secrets.token_hex(4)
    saved = {**draft, 'id': tid, 'nameZh': name.strip(), 'name': draft.get('name') or name.strip(),
             **({'descriptionZh': description.strip()[:200]} if isinstance(description, str) and description.strip() else {})}
    validate(saved)
    with _store.connection() as conn:
        conn.execute('INSERT INTO scene_themes (id, owner_id, project_id, draft, theme) VALUES (%s,%s,%s,false,%s)',
                     [tid, owner_id, str(identifier(project_id)), Jsonb(saved)])
    return tid


def delete(owner_id, theme_id):
    """Only the creator removes a library theme; videos made with it keep their frozen copy."""
    if not (isinstance(theme_id, str) and LIBRARY.fullmatch(theme_id)): raise StoreError('not_found', '没有这个主题')
    with _store.connection() as conn:
        row = conn.execute('SELECT owner_id FROM scene_themes WHERE id=%s', [theme_id]).fetchone()
        if not row: raise StoreError('not_found', '没有这个主题')
        if str(row['owner_id']) != str(owner_id): raise StoreError('forbidden', '只有创建者可以删除这个主题')
        conn.execute('DELETE FROM scene_themes WHERE id=%s', [theme_id])
    return {'deleted': theme_id}
