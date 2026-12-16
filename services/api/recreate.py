"""复刻 and 风格库: start a recreation from a reference video, the tools its agent uses (theme draft, comparison, proposal),
the person's save to the library, and the library's themes and scene examples."""
import asyncio
import uuid
from urllib.parse import unquote

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse
from pydantic import Field

from services.api.common import Body, owner
from services.projects.store import StoreError
from services.studio import library, recreate
from services.studio.templates import Templates

router = APIRouter()


def _human(request):
    if getattr(request.state, 'token', None): raise StoreError('forbidden', '这个操作需要你在网页上完成')


def _ready(request, project):
    # Chapters right away (free, local), as a new project gets.
    return request.app.state.visual.prepare(project['id'], project['revision'])


@router.post('/api/recreations/upload', status_code=201)
async def recreation_upload(request: Request):
    """A reference video as the raw request body (Content-Type video/*, X-Filename URL-encoded)."""
    from starlette.concurrency import run_in_threadpool
    from starlette.requests import ClientDisconnect
    from services.studio import breakdowns as bd
    _human(request)
    kind = request.headers.get('content-type', '').split(';')[0]
    filename = unquote(request.headers.get('x-filename', ''))[:160] or '参考视频'
    ext = bd.VIDEO_TYPES.get(kind) or next((e for e in bd.VIDEO_TYPES.values() if filename.lower().endswith(e)), None)
    if not ext: raise StoreError('content_type', '只支持 mp4、mov、webm、mkv 视频')
    target = bd.WORK / 'uploads'; target.mkdir(parents=True, exist_ok=True)
    path = target / f'recreate-{uuid.uuid4()}{ext}'
    size, deadline = 0, asyncio.get_running_loop().time() + 600
    try:
        with path.open('xb') as out:
            async for chunk in request.stream():
                size += len(chunk)
                if size > bd.MAX_UPLOAD: raise StoreError('validation', '视频不能超过 200MB')
                if asyncio.get_running_loop().time() > deadline: raise StoreError('validation', '上传超时')
                out.write(chunk)
        if size == 0: raise StoreError('validation', '没有收到视频内容')
        project = await run_in_threadpool(recreate.from_upload_path, request.app.state.store, owner(request), path, filename)
        return _ready(request, project)
    except ClientDisconnect:
        path.unlink(missing_ok=True)
        raise StoreError('validation', '上传中断') from None
    except BaseException:
        path.unlink(missing_ok=True)
        raise


class FromBreakdown(Body):
    breakdown_id: str = Field(min_length=1, max_length=40)


@router.post('/api/recreations', status_code=201)
def recreation_from_breakdown(body: FromBreakdown, request: Request):
    _human(request)
    breakdowns = request.app.state.breakdowns
    with request.app.state.store.connection() as conn:
        row = breakdowns._own(conn, owner(request), body.breakdown_id)
    return _ready(request, recreate.from_breakdown(request.app.state.store, owner(request), row))


@router.get('/api/projects/{project_id}/recreation')
def recreation(project_id: str, request: Request):
    project = request.app.state.store.get_project(project_id)
    state = recreate.recreation(project)
    try: ref = recreate.reference(project['id'])
    except StoreError: ref = None
    draft = library.theme(library.draft_id(project['id']))
    from services.agent.workdir import AGENT_ROOT
    compares = sorted(p.name for p in (AGENT_ROOT / project['id'] / 'reference' / 'compare').glob('*.png'))
    style = AGENT_ROOT / project['id'] / 'recreation' / 'style.md'
    return {'recreation': state, 'reference': ref, 'draft_theme': draft, 'compares': compares,
            'style': style.read_text(encoding='utf-8')[:20000] if style.is_file() else None}


@router.get('/api/projects/{project_id}/reference/{name:path}')
def reference_file(project_id: str, name: str):
    path = recreate.reference_file(project_id, name)
    kind = {'.jpg': 'image/jpeg', '.png': 'image/png', '.mp4': 'video/mp4'}[path.suffix]
    return FileResponse(path, media_type=kind, headers={'Cache-Control': 'no-cache'})


class ThemeDraft(Body):
    theme: dict


@router.post('/api/projects/{project_id}/recreation/theme')
def recreation_theme(project_id: str, body: ThemeDraft, request: Request):
    """The agent's proposed theme: checked by the renderer's rules, kept as the project's draft, and used by it."""
    store = request.app.state.store
    project = store.get_project(project_id)
    recreate.recreation(project)
    saved = library.save_draft(owner(request), project['id'], body.theme)
    project = store.get_project(project['id'])
    project = store.set_theme(project['id'], project['revision'], saved['id'], touch=True)
    return {'theme': saved['id'], 'contrast': saved['contrast'], 'revision': project['revision']}


class Compare(Body):
    chapter: int = Field(ge=1, le=50)
    shot: int = Field(ge=1, le=60)


@router.post('/api/projects/{project_id}/recreation/compare')
def recreation_compare(project_id: str, body: Compare, request: Request):
    return recreate.compare(request.app.state.store, project_id, body.chapter, body.shot)


class Proposal(Body):
    name: str = Field(min_length=1, max_length=20)
    summary: str = Field(default='', max_length=60)
    theme_name: str = Field(min_length=1, max_length=20)
    formula: dict
    layouts: list
    pacing: dict = Field(default_factory=dict)
    style_summary: str = Field(default='', max_length=600)
    categories: list[str] = Field(default_factory=list, max_length=5)
    sample_chapters: list[int] = Field(min_length=1, max_length=5)


@router.post('/api/projects/{project_id}/recreation/propose')
def recreation_propose(project_id: str, body: Proposal, request: Request):
    return recreate.propose(request.app.state.store, project_id, body.model_dump())


@router.post('/api/projects/{project_id}/recreation/save')
def recreation_save(project_id: str, body: Body, request: Request):
    """The person keeps the agent's proposal: theme to the library, template and scene examples to the shared templates."""
    _human(request)
    store = request.app.state.store
    return recreate.save(store, Templates(store), owner(request), project_id)


@router.post('/api/themes/{theme_id}/delete')
def theme_delete(theme_id: str, body: Body, request: Request):
    _human(request)
    return library.delete(owner(request), theme_id)


@router.get('/api/library/examples')
def library_examples(request: Request):
    """Scene examples kept from recreations (for agents): each template's name, theme, guide and example sources."""
    return {'templates': [{'id': t['id'], 'name': t['name'], 'summary': t.get('summary'), 'theme': t['theme'], 'guide': t.get('guide'),
                           'creator': t.get('creator'), 'examples': t['examples']} for t in Templates(request.app.state.store).examples()]}
