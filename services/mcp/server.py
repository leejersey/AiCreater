"""AI Creater as an MCP server (stdio): the tools an agent (Codex, Antigravity/Gemini, Claude Code…) uses to make a video.
A thin client of the HTTP API: every check, ownership rule and paid-work confirmation stays on the server.

Environment: AICREATER_TOKEN (a personal token from 个人中心, or the session token of a web agent session),
AICREATER_API (default http://127.0.0.1:8000), AICREATER_PROJECT (the default project, set for web sessions),
AICREATER_WORKDIR (the agent's working directory; scene files are read from there).

    python -m services.mcp
"""
import json
import os
import time
from pathlib import Path

import httpx
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError

API = os.environ.get('AICREATER_API', 'http://127.0.0.1:8000').rstrip('/')
MAX_SCENE = 200 * 1024

server = MCPServer('aicreater', instructions=(
    'AI Creater makes narrated explainer videos (1920×1080, Chinese narration). A project has a storyboard script whose '
    'sections become chapters; each chapter is voiced (paid, needs the user\'s confirmation) and drawn: either with a '
    'designed layout plus words (free, fast) or with custom Remotion scene source you write and check (free). Then '
    'chapters are accepted and the whole video is exported. Chapters are numbered from 1. Read the skills in your working '
    'directory (skills/) for how to write scripts and scenes. Never invent numbers or facts that the user did not give.'))


class ApiError(ToolError):
    """A refusal the agent should read (the API's own message), not a crash."""


def _client():
    token = os.environ.get('AICREATER_TOKEN', '')
    if not token: raise ApiError('AICREATER_TOKEN is not set: create a token in 个人中心 → 连接你的 Agent')
    return httpx.Client(base_url=API, timeout=300, headers={'Authorization': 'Bearer ' + token}, trust_env=False)


def _call(method, path, body=None):
    with _client() as c:
        r = c.request(method, path, json=body) if body is not None else c.request(method, path)
    try: data = r.json()
    except ValueError: data = {'message': r.text[:500]}
    if r.status_code >= 400:
        raise ApiError(f'{r.status_code} {data.get("code", "")}: {data.get("message") or data.get("detail") or data}')
    return data


def _get(path): return _call('GET', path)
def _post(path, body=None): return _call('POST', path, body if body is not None else {})


def _project_id(project_id):
    pid = project_id or os.environ.get('AICREATER_PROJECT')
    if not pid: raise ApiError('project_id is required (no default project in this session)')
    return pid


def _project(project_id):
    return _get(f'/api/projects/{_project_id(project_id)}')


def _scene(project, chapter):
    scenes = project['scenes']
    if not isinstance(chapter, int) or not 1 <= chapter <= len(scenes):
        raise ApiError(f'chapter must be 1–{len(scenes)}')
    return scenes[chapter - 1]


def _jobs(pid):
    return _get(f'/api/projects/{pid}/visual')['jobs']


def _latest(jobs, scene_id):
    return next((j for j in jobs if j['scene_id'] == scene_id and j['kind'] == 'agent'), None)


def _version(job):
    if not job: return None
    s = job.get('input_summary') or {}
    out = {'id': job['id'], 'source': s.get('source', 'agent'), 'state': job['state'], 'accepted': job.get('accepted', False)}
    if s.get('layout_id'): out['layout'] = s['layout_id']
    if job.get('error'): out['error'] = job['error']
    if (job.get('result') or {}).get('failed'): out['failed_checks'] = job['result']['failed']
    if (job.get('result') or {}).get('content'): out['content'] = job['result']['content']
    return out


def _read_scene(path, source):
    if source: return source
    if not path: raise ApiError('give path (a .tsx file) or source')
    workdir = os.environ.get('AICREATER_WORKDIR')
    file = Path(path) if Path(path).is_absolute() or not workdir else Path(workdir) / path
    file = file.resolve()
    if workdir and not file.is_relative_to(Path(workdir).resolve()): raise ApiError('path must be inside the working directory')
    if file.suffix != '.tsx' or not file.is_file() or file.stat().st_size > MAX_SCENE: raise ApiError('path must be a .tsx file up to 200 KB')
    return file.read_text(encoding='utf-8')


# ---- projects and script ----------------------------------------------------------------------------------------

@server.tool()
def list_projects() -> dict:
    """Your video projects (newest first): id, title, chapter count."""
    return {'projects': [{'id': p['id'], 'title': p['title'], 'chapters': p.get('scene_count')} for p in _get('/api/projects')][:50]}


@server.tool()
def create_project(title: str, script_markdown: str, template_id: str | None = None) -> dict:
    """Create a project from a storyboard script (Markdown: each section `## [id] title`, then `### 口播` narration,
    `### 画面素材` on-screen material, `### 画面意图` visual intent). Optionally follow a template (list_templates)."""
    made = _post('/api/projects', {'title': title, 'source_text': script_markdown, 'manuscript_format': 'markdown',
                                    **({'template_id': template_id} if template_id else {})})
    return {'project_id': made['id'], 'chapters': len(made['scenes']), 'theme': made.get('theme_id')}


@server.tool()
def get_project(project_id: str | None = None) -> dict:
    """The project: title, theme, template, and every chapter with its narration, voice state, layout plan entry and
    latest picture version (layout / custom / agent, state, accepted)."""
    p = _project(project_id)
    jobs = _jobs(p['id'])
    plan = {c['scene_id']: c for c in _get(f'/api/projects/{p["id"]}/visual/layouts')['chapters']}
    template = (p.get('config') or {}).get('template')
    exports = [j for j in jobs if j['kind'] == 'export']
    return {'project_id': p['id'], 'title': p['title'], 'revision': p['revision'], 'theme': p.get('theme_id'),
            'theme_chosen': bool((p.get('config') or {}).get('theme_chosen')),
            'template': {'id': template['id'], 'name': template['name'], 'steps': [s['role'] for s in template['formula']['steps']]} if template else None,
            'chapters': [{'chapter': i + 1, 'narration': s['scene']['narration']['text'],
                          'voice': 'ready' if s['state'] == 'ready' else s['state'],
                          'seconds': round(s['scene']['duration_frames'] / 30, 1) if s['scene'].get('duration_frames') else None,
                          'layout_plan': {k: plan[s['id']][k] for k in ('layout', 'content') if plan.get(s['id'], {}).get(k)} or None,
                          'picture': _version(_latest(jobs, s['id']))} for i, s in enumerate(p['scenes'])],
            'export': {'state': exports[0]['state'], 'id': exports[0]['id']} if exports else None}


@server.tool()
def rename_project(title: str, project_id: str | None = None) -> dict:
    """Give the project a proper title (1–80 characters; free). New projects are named after the user's first request."""
    p = _project(project_id)
    done = _call('PATCH', f'/api/projects/{p["id"]}/title', {'expected_revision': p['revision'], 'title': title})
    return {'title': done['title'], 'revision': done['revision']}


@server.tool()
def get_script(project_id: str | None = None) -> str:
    """The storyboard script (Markdown) the chapters were built from."""
    p = _project(project_id)
    return ((p.get('config') or {}).get('manuscript') or {}).get('markdown') or p.get('source_text', '')


@server.tool()
def write_script(markdown: str, project_id: str | None = None) -> dict:
    """Replace the whole storyboard script; chapters are rebuilt from its sections (their voice and pictures are dropped)."""
    p = _project(project_id)
    done = _post(f'/api/projects/{p["id"]}/script', {'expected_revision': p['revision'], 'markdown': markdown})
    return {'chapters': len(done['scenes']), 'revision': done['revision']}


@server.tool()
def edit_chapter(chapter: int, narration: str, project_id: str | None = None) -> dict:
    """Change one chapter's narration (its voice and pictures must be made again)."""
    p = _project(project_id); s = _scene(p, chapter)
    done = _call('PATCH', f'/api/projects/{p["id"]}/visual/chapters/{s["id"]}', {'expected_revision': p['revision'], 'narration': narration})
    return {'chapters': len(done['scenes']), 'revision': done['revision']}


@server.tool()
def split_chapter(chapter: int, at: int, project_id: str | None = None) -> dict:
    """Split a chapter's narration at character position `at` into two chapters."""
    p = _project(project_id); s = _scene(p, chapter)
    done = _post(f'/api/projects/{p["id"]}/visual/chapters/{s["id"]}/split', {'expected_revision': p['revision'], 'at': at})
    return {'chapters': len(done['scenes'])}


@server.tool()
def merge_with_next(chapter: int, project_id: str | None = None) -> dict:
    """Merge a chapter with the one after it."""
    p = _project(project_id); s = _scene(p, chapter)
    done = _post(f'/api/projects/{p["id"]}/visual/chapters/{s["id"]}/merge-next', {'expected_revision': p['revision']})
    return {'chapters': len(done['scenes'])}


@server.tool()
def delete_chapter(chapter: int, project_id: str | None = None) -> dict:
    """Delete a chapter (can be restored from the web page within 10 minutes)."""
    p = _project(project_id); s = _scene(p, chapter)
    done = _post(f'/api/projects/{p["id"]}/visual/chapters/{s["id"]}/delete', {'expected_revision': p['revision'], 'confirmed': True})
    return {'chapters': len(done['scenes'])}


# ---- templates, themes, layouts ------------------------------------------------------------------------------------

@server.tool()
def list_templates() -> dict:
    """Video templates: a proven structure (steps with roles and seconds), the layouts for each step, theme and pacing."""
    lib = _get('/api/templates')
    return {'templates': [{'id': t['id'], 'name': t['name'], 'summary': t['summary'], 'angle': t['angle'], 'categories': t['categories'],
             'steps': [f'{s["role"]} {s["seconds"]}s：{s["does"]}' for s in t['formula']['steps']]} for t in lib['templates'] + lib['own']]}


@server.tool()
def get_template(template_id: str) -> dict:
    """One template in full: formula (hook pattern, steps, rhythm, visual rules, ending), layouts per step, theme, guide
    and, for built-in ones, example content per chapter."""
    return _get(f'/api/templates/{template_id}')


@server.tool()
def apply_template(template_id: str | None, use_theme: bool = True, project_id: str | None = None) -> dict:
    """Make the project follow a template (None removes it); by default also switch to the template's theme, unless the
    user already picked a theme (then it stays: see `theme_chosen` in get_project)."""
    p = _project(project_id)
    done = _post(f'/api/projects/{p["id"]}/template', {'expected_revision': p['revision'], 'template_id': template_id, 'theme': use_theme})
    return {'template': (done['config'].get('template') or {}).get('name'), 'theme': done.get('theme_id'),
            'theme_chosen': bool(done['config'].get('theme_chosen'))}


@server.tool()
def list_themes() -> dict:
    """Themes (colors and fonts every scene takes from `theme`): what each suits and its mood. Pick one that fits the
    topic; keep the user's own choice (`theme_chosen` in get_project)."""
    return {'themes': [{'id': t['id'], 'name': t.get('name_zh') or t.get('name'), 'best_for': t.get('best_for'), 'mood': t.get('mood'),
                        'dark': t.get('dark')} for t in _get('/api/themes')]}


@server.tool()
def set_theme(theme_id: str, project_id: str | None = None) -> dict:
    """Switch the project's theme (free; pictures follow on re-render). Do it when the user asks, or when the theme was
    not picked by the user (`theme_chosen` false) and another theme fits the topic better (list_themes)."""
    p = _project(project_id)
    done = _call('PATCH', f'/api/projects/{p["id"]}/theme', {'expected_revision': p['revision'], 'theme_id': theme_id})
    return {'theme': done.get('theme_id')}


@server.tool()
def list_layouts() -> dict:
    """Designed layouts: id, name, what each is for, and its fields with limits (text max characters, list counts)."""
    return {'layouts': _get('/api/templates')['layouts']}


@server.tool()
def set_chapter_layout(chapter: int, layout: str, content: dict, project_id: str | None = None) -> dict:
    """Choose a chapter's layout and write its on-screen words (checked against the layout's fields). Free; draw it with
    render_chapter once the chapter is voiced."""
    p = _project(project_id); s = _scene(p, chapter)
    done = _post(f'/api/projects/{p["id"]}/visual/layouts/chapters/{s["id"]}', {'layout': layout, 'content': content})
    return next(c for c in done['chapters'] if c['scene_id'] == s['id'])


# ---- pictures ------------------------------------------------------------------------------------------------------

@server.tool()
def check_scene(chapter: int, path: str | None = None, source: str | None = None, project_id: str | None = None) -> dict:
    """Check custom scene source (a Scene.tsx file in your working directory, or the source itself) against all gates
    on this chapter's timing, without publishing: contract, type check, render, geometry audit, blank frames, another
    voice-over timing. Returns each check, the audit text and paths of the rendered stills (look at them). Free, ~30 s.
    Also `aesthetics` (never a failure): metrics of the stills (ink = how full, text = share covered by text, elements,
    colors, still = how often the picture stops moving), the reference's numbers when there is one, and plain hints;
    and `reference_image`, a picture of the style to judge against (score the stills as skills/agent/video-workflow.md
    says)."""
    p = _project(project_id); s = _scene(p, chapter)
    return _post(f'/api/projects/{p["id"]}/visual/check', {'scene_id': s['id'], 'source': _read_scene(path, source)})


@server.tool()
def render_chapter(chapter: int, path: str | None = None, source: str | None = None, project_id: str | None = None) -> dict:
    """Draw a voiced chapter (free, local, queued): with custom scene source (path or source), or else from its layout
    plan entry. It is checked again and rendered with the voice; follow it with wait_tasks."""
    p = _project(project_id); s = _scene(p, chapter)
    if path or source:
        job = _post(f'/api/projects/{p["id"]}/visual/custom', {'scene_id': s['id'], 'expected_revision': p['revision'], 'source': _read_scene(path, source)})
    else:
        job = _post(f'/api/projects/{p["id"]}/visual/layout', {'scene_id': s['id'], 'expected_revision': p['revision']})
    return {'job_id': job['id'], 'state': job['state']}


@server.tool()
def edit_scene_text(chapter: int, content: dict, project_id: str | None = None) -> dict:
    """Change the on-screen words of the chapter's latest passed picture (its `content`), keeping its design. Free."""
    p = _project(project_id); s = _scene(p, chapter)
    job = _latest(_jobs(p['id']), s['id'])
    if not job or job['state'] != 'succeeded': raise ApiError('this chapter has no finished picture yet')
    done = _post(f'/api/projects/{p["id"]}/visual/{job["id"]}/text', {'expected_revision': p['revision'], 'content': content})
    return {'job_id': done['id'], 'state': done['state']}


@server.tool()
def accept_chapters(chapters: list[int] | None = None, project_id: str | None = None) -> dict:
    """Mark the latest passed picture of these chapters (default: all) as the version used for export."""
    p = _project(project_id); jobs = _jobs(p['id']); done = []
    for n in chapters or range(1, len(p['scenes']) + 1):
        job = _latest(jobs, _scene(p, n)['id'])
        if not job or job['state'] != 'succeeded': done.append({'chapter': n, 'accepted': False, 'why': 'no finished picture'}); continue
        if not job.get('accepted'): _post(f'/api/projects/{p["id"]}/visual/{job["id"]}/accept', {'confirmed': True, 'sha256': job['result']['sha256']})
        done.append({'chapter': n, 'accepted': True})
    return {'chapters': done}


# ---- edit -----------------------------------------------------------------------------------------------------------

@server.tool()
def set_chapter_timing(chapter: int, hold_seconds: float | None = None, transition: str | None = None, project_id: str | None = None) -> dict:
    """How a chapter sits in the video: hold its last picture for 0–3 s after the narration, and come in after the
    previous chapter with a 'crossfade' (default) or a hard 'cut'. Free; applies on the next export."""
    p = _project(project_id); s = _scene(p, chapter)
    change = {k: v for k, v in (('hold_seconds', hold_seconds), ('transition', transition)) if v is not None}
    done = _post(f'/api/projects/{p["id"]}/visual/edit', {'expected_revision': p['revision'], 'chapters': {s['id']: change}})
    return (done['config'].get('edit') or {}).get('chapters', {}).get(s['id'], {})


@server.tool()
def move_chapter(chapter: int, to: int, project_id: str | None = None) -> dict:
    """Move a chapter to position `to` (1-based); its voice and pictures stay."""
    p = _project(project_id); s = _scene(p, chapter)
    done = _post(f'/api/projects/{p["id"]}/visual/chapters/{s["id"]}/move', {'expected_revision': p['revision'], 'to': to - 1})
    return {'order': [x['scene']['narration']['text'][:20] for x in done['scenes']]}


@server.tool()
def set_music(volume: float | None = None, duck: float | None = None, remove: bool = False, project_id: str | None = None) -> dict:
    """Background music (the user uploads the file on the web page): volume 0–1 (default 0.25) and `duck`, the share of
    that volume kept while someone speaks (default 0.35). remove=True takes the music out."""
    p = _project(project_id)
    body = {'expected_revision': p['revision'], **({'clear': ['bgm']} if remove else {'bgm': {k: v for k, v in (('volume', volume), ('duck', duck)) if v is not None}})}
    done = _post(f'/api/projects/{p["id"]}/visual/edit', body)
    return {'bgm': (done['config'].get('edit') or {}).get('bgm')}


@server.tool()
def set_captions(position: str = 'bottom', size: int = 30, project_id: str | None = None) -> dict:
    """Caption style for the whole video: position 'bottom' or 'raised', font size 22–44."""
    p = _project(project_id)
    done = _post(f'/api/projects/{p["id"]}/visual/edit', {'expected_revision': p['revision'], 'caption': {'position': position, 'size': size}})
    return {'caption': (done['config'].get('edit') or {}).get('caption')}


@server.tool()
def list_overlays(project_id: str | None = None) -> dict:
    """List the project's timeline overlay items (text stickers, callouts/arrows, images, SFX, and their keyframes)."""
    p = _project(project_id)
    return {'overlays': (p['config'].get('edit') or {}).get('overlays') or []}


@server.tool()
def set_overlays(overlays: list[dict], project_id: str | None = None) -> dict:
    """Replace the project's timeline overlay tracks (text, callout, image, sfx) with optional keyframes.
    Each item needs id, kind ('text'|'callout'|'image'|'sfx'), from (frame), duration (frames >=6), x/y (0..100%), width (4..100%)."""
    p = _project(project_id)
    body = {'expected_revision': p['revision'], **({'clear': ['overlays']} if not overlays else {'overlays': overlays})}
    done = _post(f'/api/projects/{p["id"]}/visual/edit', body)
    return {'overlays': (done['config'].get('edit') or {}).get('overlays') or []}


# ---- voice (paid) --------------------------------------------------------------------------------------------------

@server.tool()
def request_voice(chapters: list[int] | None = None, project_id: str | None = None) -> dict:
    """Ask to voice chapters (default: all that need it) with Volcano TTS. PAID: this only creates a confirmation with
    the price; the user confirms it on the web page. Then call run_confirmed with its id."""
    p = _project(project_id)
    ids = [_scene(p, n)['id'] for n in chapters] if chapters else []
    c = _post('/api/confirmations', {'project_id': p['id'], 'action': 'voice', 'params': {'scene_ids': ids}})
    return {'confirmation_id': c['id'], 'chapters': [x['chapter'] for x in c['params']['scenes']],
            'estimate_cny': c['estimate'].get('maximum_cny'), 'state': c['state'],
            'next': 'Tell the user the price and ask them to confirm on the web page; then call run_confirmed.'}


@server.tool()
def confirm(confirmation_id: str) -> dict:
    """Confirm a paid request yourself. Only works with a personal token that allows paid work, where your client asked
    the user before this call; web sessions must be confirmed by the user on the page."""
    return {'state': _post(f'/api/confirmations/{confirmation_id}/approve')['state']}


@server.tool()
def run_confirmed(confirmation_id: str) -> dict:
    """Run a confirmed paid request once (e.g. voicing); returns the jobs it queued. Follow them with wait_tasks."""
    c = _get(f'/api/confirmations/{confirmation_id}')
    if c['state'] == 'pending': return {'state': 'pending', 'next': 'Not confirmed yet: ask the user to confirm on the web page.'}
    done = _post(f'/api/confirmations/{confirmation_id}/execute')
    return {'state': done['state'], 'jobs': (done.get('result') or {}).get('jobs', [])}


# ---- review, export, tasks -----------------------------------------------------------------------------------------

@server.tool()
def review(project_id: str | None = None) -> dict:
    """Content review of the narration (free rules: claims traced to evidence, ad-law wording, AI clichés, length)."""
    p = _project(project_id)
    return _post(f'/api/projects/{p["id"]}/review', {})


@server.tool()
def export_video(project_id: str | None = None) -> dict:
    """Export the whole video (MP4 + SRT) from every chapter's accepted picture. Free, local, queued."""
    p = _project(project_id)
    job = _post(f'/api/projects/{p["id"]}/visual/export', {'expected_revision': p['revision'], 'confirmed': True})
    return {'job_id': job['id'], 'state': job['state']}


@server.tool()
def get_export(project_id: str | None = None) -> dict:
    """The latest export: state, length, and where the MP4 and SRT are."""
    pid = _project_id(project_id)
    job = next((j for j in _jobs(pid) if j['kind'] == 'export'), None)
    if not job: return {'state': 'none'}
    out = {'state': job['state'], 'error': job.get('error')}
    if job['state'] == 'succeeded':
        root = Path(__file__).resolve().parents[2] / 'output/visual-workbench' / job['id']
        out.update(seconds=round(job['result'].get('durationInFrames', 0) / 30, 1), mp4=str(root / 'video.mp4'), srt=str(root / 'video.srt'),
                   url=f'{API}/api/projects/{pid}/visual/{job["id"]}/files/video.mp4')
    return out


def _active(pid):
    voice = _get(f'/api/projects/{pid}/jobs')
    voice = voice.get('jobs', voice) if isinstance(voice, dict) else voice
    rows = [j for j in _jobs(pid) if j['state'] in ('queued', 'running')]
    rows += [j for j in voice if j.get('state') in ('queued', 'running')]
    return [{'kind': j.get('kind'), 'state': j['state'], 'stage': j.get('stage')} for j in rows]


@server.tool()
def wait_tasks(seconds: int = 60, project_id: str | None = None) -> dict:
    """Wait until the project's queued and running jobs (voice, pictures, export) finish, up to `seconds` (max 150; call again
    to keep waiting).
    Returns what is still active and each chapter's picture state."""
    pid = _project_id(project_id)
    deadline = time.monotonic() + max(1, min(seconds, 150))  # under Antigravity's fixed 3-minute limit per tool call
    active = _active(pid)
    while active and time.monotonic() < deadline:
        time.sleep(3); active = _active(pid)
    p = _project(pid); jobs = _jobs(pid)
    return {'active': active, 'chapters': [{'chapter': i + 1, 'voice': s['state'], 'picture': _version(_latest(jobs, s['id']))}
                                           for i, s in enumerate(p['scenes'])]}


# ---- recreation (复刻) and the style library --------------------------------------------------------------------------

def _workdir_file(path, suffix, limit):
    workdir = os.environ.get('AICREATER_WORKDIR')
    file = (Path(path) if Path(path).is_absolute() or not workdir else Path(workdir) / path).resolve()
    if workdir and not file.is_relative_to(Path(workdir).resolve()): raise ApiError('path must be inside the working directory')
    if file.suffix != suffix or not file.is_file() or file.stat().st_size > limit: raise ApiError(f'path must be a {suffix} file up to {limit // 1024} KB')
    return file


@server.tool()
def get_reference(project_id: str | None = None) -> dict:
    """A recreation project's reference video, cut into shots: for each shot its time, length and frames (start, middle,
    end, and a dense run over its first second showing how things enter), as paths under reference/ in your working
    directory; also reference/sheet.jpg (every shot's middle frame) and reference/video.mp4. Look at the images."""
    pid = _project_id(project_id)
    data = _get(f'/api/projects/{pid}/recreation')
    ref = data.get('reference') or {}
    shots = [{'shot': s['shot'], 'start': s['start'], 'end': s['end'], 'seconds': s['seconds'],
              'frames': {k: f'reference/{v}' for k, v in s['frames'].items()}, 'entrance': [f"reference/{e['file']}" for e in s['entrance']]}
             for s in ref.get('shots', [])]
    return {'status': data['recreation'].get('status'), 'duration': ref.get('duration'), 'size': [ref.get('width'), ref.get('height')],
            'sheet': 'reference/sheet.jpg', 'video': 'reference/video.mp4', 'shots': shots,
            'draft_theme': (data.get('draft_theme') or {}).get('id'), 'proposal': data['recreation'].get('proposal')}


@server.tool()
def check_theme(path: str = 'recreation/theme.json', project_id: str | None = None) -> dict:
    """Check the theme you wrote for a recreation (a scene-theme:2 JSON file in your working directory) by the renderer's
    rules (fields, bundled fonts, readability) and make it this project's draft theme: every check_scene and picture
    afterwards uses it. Returns the problem to fix, or the contrast ratios."""
    pid = _project_id(project_id)
    file = _workdir_file(path, '.json', 64 * 1024)
    try: theme = json.loads(file.read_text(encoding='utf-8'))
    except ValueError as problem: raise ApiError(f'not valid JSON: {problem}')
    return _post(f'/api/projects/{pid}/recreation/theme', {'theme': theme})


@server.tool()
def compare_reference(chapter: int, shot: int, project_id: str | None = None) -> dict:
    """Put a reference shot's start / middle / end frames beside your chapter's latest check_scene stills at the same
    points (reference left, yours right) in one image. Look at it and fix what differs: layout, colors, type, motion."""
    pid = _project_id(project_id)
    done = _post(f'/api/projects/{pid}/recreation/compare', {'chapter': chapter, 'shot': shot})
    return {**done, 'image': f"reference/{done['name']}"}


@server.tool()
def propose_recreation(name: str, theme_name: str, formula: dict, layouts: list, sample_chapters: list[int], summary: str = '',
                       style_summary: str = '', pacing: dict | None = None, categories: list[str] | None = None,
                       project_id: str | None = None) -> dict:
    """Propose what this recreation keeps for the shared library: the theme (your draft, under theme_name), a template
    (name, summary, formula, layouts = one list of 1–3 layout ids per step, pacing). formula has: name (≤20), fits (≤60),
    hook_pattern (≤60), rhythm (≤60), ending (≤40), variations (≤80), visual_rules (2–5 short rules), avoid (1–4), and
    steps (3–8): [{role: 钩子/痛点/冲突/证据/机制/转折/总结/行动引导, seconds: 3–60, does (≤50), technique (≤40)}] and the chapters whose scenes become examples (sample_chapters). style_summary (≤600
    characters) tells later agents how this style looks and moves. The person saves it on the page; you cannot."""
    pid = _project_id(project_id)
    return _post(f'/api/projects/{pid}/recreation/propose', {'name': name, 'theme_name': theme_name, 'formula': formula, 'layouts': layouts,
                 'sample_chapters': sample_chapters, 'summary': summary, 'style_summary': style_summary, 'pacing': pacing or {},
                 'categories': categories or []})


@server.tool()
def list_scene_examples() -> dict:
    """Scene examples saved from earlier recreations (shared library): each template's name, theme, style guide and its
    example scene sources (also under skills/library/ in your working directory). Adapt their technique; never copy words."""
    done = _get('/api/library/examples')
    return {'templates': [{**t, 'examples': [{'chapter': e['chapter'], 'source': e['source'][:6000]} for e in t['examples']]} for t in done['templates']]}


# ---- inspiration ---------------------------------------------------------------------------------------------------

@server.tool()
def hot_topics(source: str = 'github', category: str = 'ai', window: str = 'week', keyword: str = '') -> dict:
    """Hot items for ideas from free sources: github, hackernews, bilibili (category ai / code / product / business /
    science; window day / week). Paid search sources are not available here."""
    from urllib.parse import urlencode
    col = _get('/api/studio/hot?' + urlencode({'source': source, 'category': category, 'window': window, **({'q': keyword} if keyword else {})}))
    return {'source': col.get('label'), 'status': col.get('status'), 'message': col.get('message'),
            'items': [{'title': i['title'], 'url': i.get('url'), 'summary': i.get('summary'), 'metrics': i.get('metrics')} for i in col.get('items', [])[:15]]}


def main():
    server.run()


if __name__ == '__main__':
    main()
