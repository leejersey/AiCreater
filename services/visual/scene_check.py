"""检查画面: runs the final gates on scene source an agent wrote, without publishing it (scripts/scene-check.ts). A voiced
chapter is checked on its measured cues; an unvoiced one on estimated cues (about five characters a second), so the
agent can design before the paid voice-over. The stills go to output/agent/<project>/checks/<n>/ for it to look at."""
import json
import re
import subprocess
import uuid

from services.projects.store import ROOT, StoreError
from services.visual.contract import measured_input
from services.visual.store import MAX_SOURCE

CHECK_ROOT = ROOT / 'output/agent'
TIMEOUT = 240
FRAMES_PER_CHAR = 6  # 5 characters a second at 30 fps


def estimated_timing(project, row):
    """Brief and cues for a chapter without measured audio: one cue per sentence, timed by its length."""
    text = row['scene']['narration']['text']
    sentences = [s for s in re.findall(r'[^。！？!?\n]+[。！？!?\n]*', text) if s] or [text]
    if len(sentences) > 30: sentences = sentences[:29] + [''.join(sentences[29:])]
    cues, at = [], 0
    for i, sentence in enumerate(sentences):
        length = max(30, len(sentence.strip()) * FRAMES_PER_CHAR)
        cues.append({'id': f'cue-{i + 1}', 'text': sentence, 'startFrame': at, 'endFrame': at + length}); at += length
    duration = min(3600, at + 15)
    if at > 3600: raise StoreError('validation', '本章口播过长（超过 120 秒），请先拆分')
    brief = {'schemaVersion': 'custom-scene-brief:1', 'id': 'scene-' + row['id'], 'title': project['title'][:80], 'narration': text,
             'visualGoal': '检查画面', 'facts': [text[i:i + 2000] for i in range(0, len(text), 2000)][:20], 'materials': [],
             'width': 1920, 'height': 1080, 'fps': 30, 'durationInFrames': duration}
    return brief, cues


def check(store, project_id, scene_id, source):
    from services import themes
    if not isinstance(source, str) or not source.strip() or len(source.encode('utf-8')) > MAX_SOURCE:
        raise StoreError('validation', f'画面源码须为 1–{MAX_SOURCE // 1024} KB')
    project = store.get_project(project_id)
    row = store._scene(project, scene_id)
    try:
        measured = measured_input(project, row); brief, cues, timing = measured['brief'], measured['cues'], 'measured'
    except StoreError:
        (brief, cues), timing = estimated_timing(project, row), 'estimated'
    index = next(i for i, s in enumerate(project['scenes']) if s['id'] == row['id']) + 1
    out = CHECK_ROOT / project['id'] / 'checks' / f'chapter-{index}-{uuid.uuid4().hex[:8]}'
    out.parent.mkdir(parents=True, exist_ok=True)
    request = out.with_suffix('.json')
    theme = themes.course_snapshot(project)
    request.write_text(json.dumps({'brief': brief, 'cues': cues, 'theme': theme, 'source': source,
                                   'reference': reference_look(project, theme)}, ensure_ascii=False))
    try:
        done = subprocess.run([str(ROOT / 'node_modules/.bin/tsx'), str(ROOT / 'scripts/scene-check.ts'), str(request), str(out)],
                              cwd=ROOT, capture_output=True, text=True, timeout=TIMEOUT)
    except subprocess.TimeoutExpired: raise StoreError('validation', f'检查超过 {TIMEOUT} 秒，画面可能过于复杂') from None
    finally: request.unlink(missing_ok=True)
    report = out / 'check.json'
    if done.returncode or not report.is_file():
        tail = (done.stderr or '').strip().splitlines()[-3:]
        raise StoreError('validation', '检查没能运行：' + ' / '.join(tail)[:600])
    result = json.loads(report.read_text())
    return {'chapter': index, 'timing': timing, 'passed': result['passed'],
            'checks': [{'gate': c['gate'], 'passed': c['passed'], 'detail': c['detail'][:1500]} for c in result['checks']],
            'audit': result['audit'][:6000], 'frames': result['frames'][:12], 'aesthetics': result.get('aesthetics'),
            'reference_image': reference_image(project)}


def reference_look(project, theme):
    """What this chapter's look is compared with: a recreation's own reference, or the reference saved with the
    project's template (from a recreation); None otherwise (only the usual ranges apply)."""
    config = project.get('config') or {}
    if config.get('recreation'):
        from services.studio import recreate
        return recreate.reference_look(project['id'], theme['colors']['background'])
    return (config.get('template') or {}).get('look')


def reference_image(project):
    """A picture to judge the stills against: the recreation's shot sheet, the reference sheet of the recreation a
    library theme came from, or the built-in theme's sample frame."""
    from services import themes
    from services.agent.workdir import AGENT_ROOT
    from services.studio import library
    config = project.get('config') or {}
    own = AGENT_ROOT / project['id'] / 'reference' / 'sheet.jpg'
    if config.get('recreation') and own.is_file(): return str(own)
    theme_id = project.get('theme_id')
    if library.is_library_id(theme_id) and library.connected():
        with library._store.connection() as conn:
            row = conn.execute('SELECT project_id FROM scene_themes WHERE id=%s', [theme_id]).fetchone()
        sheet = AGENT_ROOT / str(row['project_id']) / 'reference' / 'sheet.jpg' if row and row['project_id'] else None
        if sheet and sheet.is_file(): return str(sheet)
    sample = themes.PREVIEWS / f'{theme_id}.jpg'
    return str(sample) if sample.is_file() else None
