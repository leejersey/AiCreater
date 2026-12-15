"""Compiles every chapter's live 30fps preview scene (custom workspace TSX, explicit layout plan, or smart auto-layout).

This eliminates placeholder draft cards in the right-hand Remotion Player: even before voiceover or background MP4
rendering, every chapter runs a real Scene component with the project's theme tokens and kit primitives.
"""
import hashlib
import json
import os
import re
import subprocess
import threading
from pathlib import Path

from services.agent.workdir import AGENT_ROOT
from services.projects.store import ROOT
from services.themes import course_snapshot
from services.visual import layouts

COMPILE_SCRIPT = ROOT / 'scripts' / 'compile-live-scenes.mjs'
LAYOUT_DIR = ROOT / 'packages' / 'scene-layouts' / 'layouts'

FONT_STACKS = {
    'Noto Sans SC': '"Noto Sans SC", sans-serif',
    'Noto Serif SC': '"Noto Serif SC", "Noto Sans SC", serif',
    'LXGW WenKai': '"LXGW WenKai", "Noto Sans SC", cursive',
    'JetBrains Mono': '"JetBrains Mono", "Noto Sans SC", monospace',
}

_CACHE_LOCK = threading.Lock()
_COMPILE_CACHE: dict[str, tuple[str | None, str | None]] = {}
_CACHE_MAX = 512

_SENTENCE_SPLIT = re.compile(r'[。！？；\n]+')
_CLAUSE_SPLIT = re.compile(r'[，、：,:]+')
_LEADING_FILL = re.compile(r'^(?:那|其实|那么|首先|其次|最后|另外|但是|不过|所以|而且|然后|接下来|比如|举个例子|总结一下)[，、：\s]*')


def _clip(text: str, limit: int) -> str:
    clean = layouts.safe_text(re.sub(r'\s+', ' ', (text or '').strip()))
    if len(clean) <= limit:
        return clean
    if limit <= 2:
        return clean[:limit]
    return clean[: limit - 1].rstrip('，、：；,. ') + '…'


def _sentences(text: str) -> list[str]:
    raw = [re.sub(r'\s+', ' ', part).strip() for part in _SENTENCE_SPLIT.split(text or '')]
    return [s for s in raw if s]


def _clauses(text: str) -> list[str]:
    out = []
    for sent in _sentences(text):
        for part in _CLAUSE_SPLIT.split(sent):
            clean = _LEADING_FILL.sub('', part.strip())
            if len(clean) >= 2:
                out.append(clean)
    return out


def build_kit_theme(project: dict) -> dict:
    """Flattens the project's frozen theme snapshot (including custom theme_accent) into KitTheme props."""
    snap = course_snapshot(project)
    fonts = snap['fonts']
    shape = snap['shape']
    props = {
        **snap['colors'],
        'fontDisplay': FONT_STACKS.get(fonts['display'], FONT_STACKS['Noto Sans SC']),
        'fontBody': FONT_STACKS.get(fonts['body'], FONT_STACKS['Noto Sans SC']),
        'fontMono': FONT_STACKS.get(fonts['mono'], FONT_STACKS['JetBrains Mono']),
        'radius': shape['radius'],
        'ruleWidth': shape['ruleWidth'],
        'ruleDash': shape['ruleDash'],
        'dark': snap['dark'],
    }
    return {
        'id': snap['id'],
        'name_zh': snap['nameZh'],
        'props': props,
        'decoration': snap['decoration'],
        'caption': snap['caption'],
    }


def _find_workspace_scene(project_id: str, scene_id: str, index: int) -> tuple[str, str, float] | None:
    """Checks output/agent/<project_id>/scenes/ for a chapter-specific custom TSX file."""
    scenes_dir = (AGENT_ROOT / project_id / 'scenes').resolve()
    if not scenes_dir.is_dir():
        return None
    n = index + 1
    candidates = [
        f'chapter-{n}.tsx',
        f'chapter-{n}/Scene.tsx',
        f'chapter_{n}.tsx',
        f'chapter_{n}/Scene.tsx',
        f'{scene_id}.tsx',
        f'{scene_id}/Scene.tsx',
    ]
    found: list[tuple[float, str, Path]] = []
    for rel in candidates:
        p = (scenes_dir / rel).resolve()
        try:
            p.relative_to(scenes_dir)
        except ValueError:
            continue
        if p.is_file() and not p.is_symlink():
            stat = p.stat()
            if 0 < stat.st_size <= 204_800:
                found.append((stat.st_mtime, f'scenes/{rel}', p))
    if not found:
        return None
    found.sort(key=lambda x: x[0], reverse=True)
    mtime, rel_path, best = found[0]
    try:
        return best.read_text(encoding='utf-8'), rel_path, mtime
    except OSError:
        return None


def _auto_layout_for_chapter(project_title: str, scene_row: dict, index: int, total: int) -> tuple[str, dict]:
    """Maps an unstyled chapter's narration into a validated built-in layout so live preview is never a text stub."""
    narration = (scene_row.get('scene') or {}).get('narration', {}).get('text', '') or ''
    sents = _sentences(narration)
    clauses = _clauses(narration)
    first = sents[0] if sents else narration or f'第 {index + 1} 章'
    second = sents[1] if len(sents) > 1 else (clauses[1] if len(clauses) > 1 else '')
    headline = _clip(_LEADING_FILL.sub('', clauses[0] if clauses else first), 18) or f'第 {index + 1} 章'

    # Chapter 1: crisp chapter title-card
    if index == 0:
        candidate = {
            'index': '01',
            'kicker': _clip(project_title, 12) or '主题拆解',
            'title': headline,
            **({'subtitle': _clip(second or first, 30)} if (second or first) else {}),
        }
        try:
            return 'title-card', layouts.check_content('title-card', candidate)
        except ValueError:
            pass

    # Final chapter (when >= 3 chapters): punchy quote wrap-up
    if total >= 3 and index == total - 1:
        candidate = {
            'tag': f'第 {index + 1:02d} 章',
            'quote': _clip(first, 44) or headline,
            'author': _clip(project_title, 16) or '核心结论',
            **({'comment': _clip(second, 30)} if second else {}),
        }
        try:
            return 'quote', layouts.check_content('quote', candidate)
        except ValueError:
            pass

    # Middle chapters: rotate between steps, checklist, and concept based on sentence richness
    if len(clauses) >= 3 and index % 3 == 1:
        step_pool = clauses[1:5] if len(clauses) >= 4 else clauses[:4]
        step_rows = []
        for c in step_pool:
            label = _clip(c, 8)
            rest = c[8:].lstrip('，、：:,. ') if len(c) > 8 else ''
            note = _clip(rest, 16) if rest else (_clip(c, 16) if len(c) > 8 else None)
            if label:
                step_rows.append({'label': label, **({'note': note} if note and note != label else {})})
        if len(step_rows) >= 3:
            candidate = {'title': headline, 'steps': step_rows[:4]}
            try:
                return 'steps', layouts.check_content('steps', candidate)
            except ValueError:
                pass

    if len(clauses) >= 3 and index % 3 == 2:
        items = [_clip(c, 20) for c in clauses[:4] if _clip(c, 20)]
        if len(items) >= 3:
            candidate = {'title': headline, 'items': items}
            try:
                return 'checklist', layouts.check_content('checklist', candidate)
            except ValueError:
                pass

    if len(clauses) >= 2:
        parts = [_clip(c, 10) for c in clauses[1:5] if _clip(c, 10)]
        if len(parts) < 2:
            parts = [_clip(clauses[0], 10) or '核心', _clip(clauses[-1], 10) or '要点']
        candidate = {
            'term': _clip(headline, 12) or f'第 {index + 1} 章',
            'definition': _clip(narration, 54) or headline,
            'parts': parts[:4],
        }
        try:
            return 'concept', layouts.check_content('concept', candidate)
        except ValueError:
            pass

    # Safe universal fallback: title-card
    fallback = {
        'index': f'{index + 1:02d}',
        'kicker': _clip(project_title, 12) or '章节预览',
        'title': headline,
        **({'subtitle': _clip(narration, 30)} if narration else {}),
    }
    return 'title-card', layouts.check_content('title-card', fallback)


def _layout_mtime(layout_id: str) -> int:
    p = LAYOUT_DIR / f'{layout_id}.tsx'
    try:
        return int(p.stat().st_mtime)
    except OSError:
        return 0


def _compile_batch(items: list[dict]) -> dict[str, tuple[str | None, str | None]]:
    """Invokes scripts/compile-live-scenes.mjs once for all cache-missed scenes."""
    if not items:
        return {}
    node_bin = os.environ.get('AICREATER_NODE_BIN', 'node')
    proc = subprocess.run(
        # tsx loads the scene contract (TypeScript) the compiler checks every source against.
        [node_bin, '--import', 'tsx', str(COMPILE_SCRIPT)],
        input=json.dumps({'items': items}, ensure_ascii=False),
        capture_output=True,
        text=True,
        cwd=str(ROOT),
        timeout=20,
    )
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or '实时场景编译进程异常').strip()[:300]
        return {it['id']: (None, err) for it in items}
    data = json.loads(proc.stdout or '{}')
    out: dict[str, tuple[str | None, str | None]] = {}
    for row in data.get('results') or []:
        out[row['id']] = (row.get('code'), row.get('error'))
    return out


def build_live_scenes(project: dict) -> dict:
    """Returns the project's full KitTheme plus compiled CJS render code for every chapter."""
    project_id = project['id']
    project_title = project.get('title') or ''
    scenes = project.get('scenes') or []
    plan_chapters = ((project.get('config') or {}).get('layout_plan') or {}).get('chapters') or {}
    layout_names = {spec['id']: spec['name'] for spec in layouts.catalog()}

    specs: list[dict] = []
    to_compile: list[dict] = []
    cache_keys: dict[str, str] = {}

    for idx, scene_row in enumerate(scenes):
        sid = scene_row['id']
        ws = _find_workspace_scene(project_id, sid, idx)
        if ws is not None:
            source, rel_path, mtime = ws
            sha = hashlib.sha256(('ws\0' + source).encode('utf-8')).hexdigest()
            spec = {
                'scene_id': sid,
                'source_kind': 'workspace',
                'layout_id': None,
                'label': f'定制代码 · {Path(rel_path).name}',
                'source_path': rel_path,
                'mtime': mtime,
                'sha256': sha,
            }
            payload = {'id': sid, 'source': source}
        else:
            entry = plan_chapters.get(sid)
            layout_id = None
            content = None
            source_kind = 'auto'
            if isinstance(entry, dict) and entry.get('layout') in layout_names:
                try:
                    content = layouts.check_content(entry['layout'], entry.get('content'))
                    layout_id = entry['layout']
                    source_kind = 'layout'
                except ValueError:
                    layout_id = None
            if layout_id is None:
                layout_id, content = _auto_layout_for_chapter(project_title, scene_row, idx, len(scenes))
                source_kind = 'auto'
            canonical = json.dumps({'l': layout_id, 'm': _layout_mtime(layout_id), 'c': content}, sort_keys=True, ensure_ascii=False)
            sha = hashlib.sha256(('ly\0' + canonical).encode('utf-8')).hexdigest()
            l_name = layout_names.get(layout_id, layout_id)
            spec = {
                'scene_id': sid,
                'source_kind': source_kind,
                'layout_id': layout_id,
                'label': f'{"版式" if source_kind == "layout" else "智能版式"} · {l_name}',
                'source_path': None,
                'mtime': None,
                'sha256': sha,
            }
            payload = {'id': sid, 'layout': layout_id, 'content': content}

        specs.append(spec)
        cache_keys[sid] = sha
        with _CACHE_LOCK:
            hit = sha in _COMPILE_CACHE
        if not hit:
            to_compile.append(payload)

    if to_compile:
        compiled = _compile_batch(to_compile)
        with _CACHE_LOCK:
            if len(_COMPILE_CACHE) + len(compiled) > _CACHE_MAX:
                _COMPILE_CACHE.clear()
            for sid, pair in compiled.items():
                _COMPILE_CACHE[cache_keys[sid]] = pair

    chapters_out = {}
    with _CACHE_LOCK:
        for spec in specs:
            sid = spec['scene_id']
            code, err = _COMPILE_CACHE.get(spec['sha256'], (None, '未找到编译结果'))
            chapters_out[sid] = {**spec, 'code': code, 'error': err}

    theme_bundle = build_kit_theme(project)
    return {
        'theme': theme_bundle['props'],
        'decoration': theme_bundle['decoration'],
        'caption': theme_bundle['caption'],
        'theme_id': theme_bundle['id'],
        'theme_name': theme_bundle['name_zh'],
        'chapters': chapters_out,
    }
