"""复刻: a reference video becomes a project whose agent (Codex) recreates its style and structure, and the person saves
the result to the shared library (a theme, a template and scene examples).

The reference is cut into shots here (local ffmpeg, free): each shot keeps three frames (start, middle, end) and a dense
run over its first second, so the agent can see how things enter. Everything goes to the project's working directory
under reference/ (shots.json, frames, an index sheet, a small copy of the video). The agent reads them with its own
tools, proposes a theme (`check_theme` → a draft theme the project renders with), draws two or three shots and compares
them with the reference (`compare_reference`), then proposes what to keep (`propose_recreation`). Only the person saves
to the library. Only style and structure are recreated: no words, people or footage of the reference."""
import json
import shutil
import subprocess
from pathlib import Path

from psycopg.types.json import Jsonb

from services.agent.workdir import AGENT_ROOT
from services.projects.store import StoreError, identifier
from services.studio import media

MAX_SECONDS = 300
MAX_SHOTS = 40
MIN_SHOT = 1.0  # seconds between shot changes
ENTRANCE = (0.1, 0.3, 0.55, 0.9)  # seconds into a shot: how its picture comes in
PLACEHOLDER = ('## [ref] 参考视频\n\n### 口播\n这是一个复刻项目，Agent 会按参考视频的结构写出代表镜头，再替换成你自己的内容。\n\n'
               '### 画面素材\n参考视频\n\n### 画面意图\n复刻参考视频的风格与节奏\n')


def _ffmpeg(args, timeout=120):
    try: subprocess.run(['ffmpeg', '-v', 'error', '-y', *args], capture_output=True, text=True, timeout=timeout, check=True)
    except subprocess.CalledProcessError as failed:
        raise StoreError('validation', f'处理参考视频失败：{(failed.stderr or "").strip()[-200:]}') from None
    except (subprocess.TimeoutExpired, FileNotFoundError) as problem:
        raise StoreError('validation', f'处理参考视频失败：{type(problem).__name__}') from None


def shot_bounds(duration, changes, limit=MAX_SHOTS, gap=MIN_SHOT):
    """Shot starts from the strongest picture changes (at least `gap` seconds apart, at most `limit` shots), as
    [(start, end)] in order."""
    starts = [0.0]
    for t in changes:  # strongest first
        if len(starts) >= limit: break
        if gap <= t <= duration - gap and all(abs(t - s) >= gap for s in starts): starts.append(round(t, 2))
    starts.sort()
    return [(s, round(starts[i + 1] if i + 1 < len(starts) else duration, 2)) for i, s in enumerate(starts)]


def extract(video, root):
    """Cuts the reference into shots with frames under root/reference/; returns shots.json's content."""
    info = media.probe(video)
    if info['duration'] > MAX_SECONDS: raise StoreError('validation', f'参考视频最长 {MAX_SECONDS // 60} 分钟')
    ref = Path(root) / 'reference'
    if ref.exists(): shutil.rmtree(ref)
    (ref / 'frames').mkdir(parents=True)
    try: changes = media.scene_changes(video, MAX_SHOTS * 2)
    except media.MediaError: changes = []
    shots = []
    for i, (start, end) in enumerate(shot_bounds(info['duration'], changes)):
        span = end - start
        marks = {'start': start + min(0.15, span * 0.1), 'middle': start + span / 2, 'end': max(start, end - min(0.15, span * 0.1))}
        frames = {}
        for label, t in marks.items():
            name = f'frames/shot-{i + 1:02d}-{label}.jpg'
            _ffmpeg(['-ss', f'{t:.2f}', '-i', str(video), '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '4', str(ref / name)])
            frames[label] = name
        entrance = []
        for k, dt in enumerate(t for t in ENTRANCE if t < span):
            name = f'frames/shot-{i + 1:02d}-in-{k + 1}.jpg'
            _ffmpeg(['-ss', f'{start + dt:.2f}', '-i', str(video), '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '5', str(ref / name)])
            entrance.append({'t': round(dt, 2), 'file': name})
        shots.append({'shot': i + 1, 'start': start, 'end': end, 'seconds': round(span, 2), 'frames': frames, 'entrance': entrance})
    # An index: every shot's middle frame, six to a row.
    middles = [str(ref / s['frames']['middle']) for s in shots]
    cols = min(6, len(middles)); rows = (len(middles) + cols - 1) // cols
    inputs = [x for m in middles for x in ('-i', m)]
    pad = cols * rows - len(middles)
    filters = ''.join(f'[{i}]scale=320:180,setsar=1[s{i}];' for i in range(len(middles)))
    filters += ''.join(f'color=c=black:s=320x180:d=1[p{k}];' for k in range(pad))
    cells = ''.join(f'[s{i}]' for i in range(len(middles))) + ''.join(f'[p{k}]' for k in range(pad))
    layout = '|'.join(f'{(i % cols) * 320}_{(i // cols) * 180}' for i in range(cols * rows))
    _ffmpeg([*inputs, '-filter_complex', f'{filters}{cells}xstack=inputs={cols * rows}:layout={layout}', '-frames:v', '1', '-q:v', '4', str(ref / 'sheet.jpg')])
    # A small copy to watch on the page and for the agent (no sound: only the picture is recreated).
    _ffmpeg(['-i', str(video), '-an', '-vf', 'scale=-2:480', '-c:v', 'libx264', '-crf', '30', '-preset', 'veryfast', '-movflags', '+faststart',
             str(ref / 'video.mp4')], timeout=600)
    data = {'duration': info['duration'], 'width': info['width'], 'height': info['height'], 'shots': shots,
            'files': {'sheet': 'sheet.jpg', 'video': 'video.mp4'}}
    (ref / 'shots.json').write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding='utf-8')
    return data


def _set(store, project_id, patch):
    """Merges `patch` into the project's config.recreation (status and proposal; not a structural change)."""
    with store.connection() as conn:
        row = conn.execute('SELECT config FROM projects WHERE id=%s FOR UPDATE', [str(identifier(project_id))]).fetchone()
        if not row: raise StoreError('not_found', 'Project not found')
        current = (row['config'] or {}).get('recreation') or {}
        conn.execute("UPDATE projects SET config=jsonb_set(config,'{recreation}',%s) WHERE id=%s",
                     [Jsonb({**current, **patch}), str(identifier(project_id))])


def recreation(project):
    value = (project.get('config') or {}).get('recreation')
    if not isinstance(value, dict): raise StoreError('not_ready', '这不是复刻项目')
    return value


def create(store, owner_id, video, title):
    """A recreation project from a video file: the project, its reference frames, and status ready."""
    title = ('复刻：' + (title or '参考视频').rsplit('.', 1)[0])[:40]
    project = store.create_project(title, PLACEHOLDER, owner_id, manuscript_format='markdown')
    try:
        data = extract(video, AGENT_ROOT / project['id'])
    except (StoreError, media.MediaError) as problem:
        store.delete_project(project['id'], project['revision'], True)
        raise StoreError('validation', str(problem)) from None
    _set(store, project['id'], {'status': 'ready', 'title': title, 'shots': len(data['shots']), 'duration': data['duration']})
    return store.get_project(project['id'])


def reference(project_id):
    path = AGENT_ROOT / str(identifier(project_id)) / 'reference' / 'shots.json'
    if not path.is_file(): raise StoreError('not_found', '这个复刻还没有参考帧')
    return json.loads(path.read_text(encoding='utf-8'))


def reference_file(project_id, name):
    """A file under reference/ (frames, sheet, video, compare images), for the page."""
    root = (AGENT_ROOT / str(identifier(project_id)) / 'reference').resolve()
    path = (root / name).resolve()
    if not path.is_relative_to(root) or not path.is_file() or path.suffix not in ('.jpg', '.png', '.mp4'): raise StoreError('not_found', '没有这个文件')
    return path


def reference_look(project_id, background):
    """The reference's look (ink, colors, stillness over each shot's start / middle / end), measured once and cached in
    reference/look.json; None when it cannot be measured."""
    ref = AGENT_ROOT / str(identifier(project_id)) / 'reference'
    cache = ref / 'look.json'
    if cache.is_file():
        try:
            cached = json.loads(cache.read_text(encoding='utf-8'))
            if cached.get('background') == background: return cached['look']
        except ValueError: pass
    try: shots = reference(project_id)['shots']
    except StoreError: return None
    picked = shots if len(shots) <= 12 else [shots[round(i * (len(shots) - 1) / 11)] for i in range(12)]
    images = [str(ref / s['frames'][k]) for s in picked for k in ('start', 'middle', 'end')]
    from services.projects.store import ROOT
    try:
        done = subprocess.run([str(ROOT / 'node_modules/.bin/tsx'), str(ROOT / 'scripts/look-measure.ts'), background, *images],
                              cwd=ROOT, capture_output=True, text=True, timeout=120, check=True)
        look = json.loads(done.stdout.strip().splitlines()[-1])
    except (subprocess.SubprocessError, ValueError, IndexError): return None
    cache.write_text(json.dumps({'background': background, 'look': look}), encoding='utf-8')
    return look


def compare(store, project_id, chapter, shot):
    """The reference shot's start / middle / end frames beside the chapter's latest checked stills at about the same
    point of the chapter, one pair per row, as reference/compare/chapter-N-shot-M.png."""
    project = store.get_project(project_id)
    recreation(project)
    shots = reference(project['id'])['shots']
    if not isinstance(shot, int) or not 1 <= shot <= len(shots): raise StoreError('validation', f'shot 须为 1–{len(shots)}')
    if not isinstance(chapter, int) or not 1 <= chapter <= len(project['scenes']): raise StoreError('validation', f"chapter 须为 1–{len(project['scenes'])}")
    checks = sorted((AGENT_ROOT / project['id'] / 'checks').glob(f'chapter-{chapter}-*/frame-*.png'), key=lambda p: p.stat().st_mtime)
    if not checks: raise StoreError('not_ready', f'第 {chapter} 章还没有检查过的画面，先用 check_scene 检查')
    latest = sorted(p for p in checks if p.parent == checks[-1].parent)
    number = lambda p: int(p.stem.split('-')[1])
    first, last = number(latest[0]), number(latest[-1])
    ref = AGENT_ROOT / project['id'] / 'reference'
    rows = []
    for k, label in enumerate(('start', 'middle', 'end')):
        target = first + (last - first) * (0.1, 0.5, 0.95)[k]
        mine = min(latest, key=lambda p: abs(number(p) - target))
        rows.append((ref / shots[shot - 1]['frames'][label], mine))
    out = ref / 'compare' / f'chapter-{chapter}-shot-{shot}.png'
    out.parent.mkdir(exist_ok=True)
    inputs = [x for a, b in rows for x in ('-i', str(a), '-i', str(b))]
    filters = ''.join(f'[{i}]scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2,setsar=1,format=rgb24[v{i}];' for i in range(6))
    filters += ''.join(f'[v{2 * r}][v{2 * r + 1}]hstack[r{r}];' for r in range(3)) + '[r0][r1][r2]vstack=inputs=3'
    _ffmpeg([*inputs, '-filter_complex', filters, '-frames:v', '1', str(out)])
    return {'image': str(out), 'name': f'compare/{out.name}', 'left': '参考', 'right': f'第 {chapter} 章', 'rows': ['开头', '中间', '结尾']}


def propose(store, project_id, value):
    """What the agent suggests keeping: name, summary, the structure (one step per kept shot group) and the sample
    chapters. Checked against the template rules; the person saves it."""
    from services.studio.templates import check_spec
    project = store.get_project(project_id)
    recreation(project)
    from services.studio import library
    if library.theme(library.draft_id(project['id'])) is None: raise StoreError('not_ready', '先用 check_theme 定下主题草稿')
    if not isinstance(value, dict): raise StoreError('validation', '提案须为对象')
    samples = value.get('sample_chapters') or []
    if not isinstance(samples, list) or not 1 <= len(samples) <= 5 or any(type(c) is not int or not 1 <= c <= len(project['scenes']) for c in samples):
        raise StoreError('validation', f"sample_chapters: 1–5 个章节号（1–{len(project['scenes'])}）")
    spec = {'name': value.get('name'), 'summary': value.get('summary'), 'theme': library.draft_id(project['id']),
            'formula': value.get('formula'), 'layouts': value.get('layouts'), 'pacing': value.get('pacing') or {},
            'guide': value.get('style_summary'), 'categories': value.get('categories') or [], 'angle': 'custom'}
    try: checked = check_spec(spec)
    except ValueError as problem: raise StoreError('validation', f'提案不合格：{problem}') from None
    theme_name = value.get('theme_name')
    if not isinstance(theme_name, str) or not 1 <= len(theme_name.strip()) <= 20: raise StoreError('validation', 'theme_name: 1–20 个字')
    proposal = {'template': checked, 'theme_name': theme_name.strip(), 'sample_chapters': samples}
    _set(store, project['id'], {'status': 'proposed', 'proposal': proposal})
    return {'status': 'proposed', 'proposal': proposal}


def save(store, templates, owner_id, project_id):
    """The person keeps a proposal: the draft theme goes to the library and the template (with the sample chapters'
    scene sources as examples) to the shared templates."""
    from services.agent.workdir import AGENT_ROOT as root
    from services.studio import library
    project = store.get_project(project_id)
    state = recreation(project)
    proposal = state.get('proposal')
    if state.get('status') != 'proposed' or not proposal: raise StoreError('not_ready', 'Agent 还没有提出要存进库的方案')
    examples = []
    for chapter in proposal['sample_chapters']:
        path = root / project['id'] / 'scenes' / f'chapter-{chapter}.tsx'
        if path.is_file(): examples.append({'chapter': chapter, 'source': path.read_text(encoding='utf-8')[:120_000]})
    theme_id = library.publish(owner_id, project['id'], proposal['theme_name'], proposal['template'].get('summary'))
    from services import themes
    look = reference_look(project['id'], themes.course_snapshot(project)['colors']['background'])
    template = templates.save(owner_id, {**proposal['template'], 'theme': theme_id, 'examples': examples, **({'look': look} if look else {})},
                              source='recreate')
    _set(store, project['id'], {'status': 'saved', 'theme_id': theme_id, 'template_id': template['id']})
    return {'theme_id': theme_id, 'template_id': template['id'], 'examples': len(examples)}


def from_upload_path(store, owner_id, path, filename):
    try: return create(store, owner_id, path, filename)
    finally: Path(path).unlink(missing_ok=True)


def from_breakdown(store, owner_id, breakdown):
    """A recreation from a breakdown whose uploaded video is still kept."""
    video = Path(breakdown.get('video_path') or '')
    if not video.is_file(): raise StoreError('not_ready', '这条拆解的原视频已经过期删除，请重新上传')
    return create(store, owner_id, video, breakdown['source'].get('title'))

