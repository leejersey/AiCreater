"""The web page's agent panel: local agents available, sessions of a project, messages, stop, permission answers, and
the event stream (server-sent events, resumable from any sequence number). People only: tokens cannot drive agents."""
import asyncio
import json

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import Field

from services.api.common import Body, owner
from services.projects.store import StoreError

router = APIRouter()
NO_STORE = {'Cache-Control': 'no-store'}
STREAM_SECONDS = 1800


class SessionCreate(Body):
    agent: str = Field(pattern='^(codex|agy)$')
    model: str | None = Field(default=None, max_length=80)


class Message(Body):
    text: str = Field(min_length=1, max_length=8000)


class SkillWrite(Body):
    name: str = Field(min_length=1, max_length=40)
    markdown: str = Field(min_length=1, max_length=32768)


class MemoryWrite(Body):
    markdown: str = Field(default='', max_length=32768)


class PermissionAnswer(Body):
    option_id: str | None = Field(default=None, max_length=200)  # None refuses


def _agents(request):
    if getattr(request.state, 'token', None): raise StoreError('forbidden', 'Agent 会话只能在网页上使用')
    return request.app.state.agents


@router.get('/api/agent/available')
def available(request: Request, refresh: bool = False):
    return JSONResponse(_agents(request).available(refresh=refresh), headers=NO_STORE)


@router.get('/api/projects/{project_id}/agent/sessions')
def sessions(project_id: str, request: Request):
    return JSONResponse({'sessions': _agents(request).list(owner(request), project_id)}, headers=NO_STORE)


@router.post('/api/projects/{project_id}/agent/sessions', status_code=201)
def create(project_id: str, body: SessionCreate, request: Request):
    return _agents(request).create(owner(request), project_id, body.agent, body.model)


@router.post('/api/agent/sessions/{session_id}/messages', status_code=202)
def message(session_id: str, body: Message, request: Request):
    return _agents(request).send(owner(request), session_id, body.text)


@router.post('/api/agent/sessions/{session_id}/stop')
def stop(session_id: str, body: Body, request: Request):
    return _agents(request).stop(owner(request), session_id)


@router.post('/api/agent/sessions/{session_id}/permissions/{permission_id}')
def answer(session_id: str, permission_id: str, body: PermissionAnswer, request: Request):
    return _agents(request).answer(owner(request), session_id, permission_id, body.option_id)


@router.get('/api/agent/sessions/{session_id}/events')
async def events(session_id: str, request: Request, after: int = 0, stream: bool = True):
    agents, user = _agents(request), owner(request)
    first = await asyncio.to_thread(agents.events, user, session_id, after)  # 404 before streaming
    if not stream: return JSONResponse(first, headers=NO_STORE)

    async def feed():
        last, state, quiet, page = after, None, 0, first
        for _ in range(STREAM_SECONDS * 2):
            if await request.is_disconnected(): return
            if page['events']:
                last = page['events'][-1]['seq']
                yield f'event: events\ndata: {json.dumps(page["events"], ensure_ascii=False, default=str)}\n\n'
            if page['session']['state'] != state:
                state = page['session']['state']
                yield f'event: session\ndata: {json.dumps(page["session"], ensure_ascii=False)}\n\n'
            quiet = 0 if page['events'] else quiet + 1
            if quiet and quiet % 30 == 0: yield ': keep-alive\n\n'
            await asyncio.sleep(0.5)
            page = await asyncio.to_thread(agents.events, user, session_id, last)
    return StreamingResponse(feed(), media_type='text/event-stream', headers={'Cache-Control': 'no-cache, no-store, no-transform', 'X-Accel-Buffering': 'no'})


def _owned(request, project_id):
    from services.projects.store import identifier
    _agents(request)
    try: key = identifier(project_id)
    except StoreError: raise StoreError('not_found', '项目不存在') from None
    with request.app.state.store.connection() as conn:
        if not conn.execute('SELECT 1 FROM projects WHERE id=%s AND owner_id=%s', [key, owner(request)]).fetchone():
            raise StoreError('not_found', '项目不存在')


@router.get('/api/projects/{project_id}/agent/skills')
def skills(project_id: str, request: Request):
    from services.agent.workdir import skills as listed
    _owned(request, project_id)
    return JSONResponse({'skills': listed(project_id)}, headers=NO_STORE)


@router.post('/api/projects/{project_id}/agent/skills', status_code=201)
def write_skill(project_id: str, body: SkillWrite, request: Request):
    from services.agent.workdir import write_skill as write
    _owned(request, project_id)
    try: return write(project_id, body.name, body.markdown)
    except ValueError as problem: raise StoreError('validation', str(problem)) from None


@router.post('/api/projects/{project_id}/agent/skills/{name}/delete')
def delete_skill(project_id: str, name: str, request: Request):
    from services.agent.workdir import delete_skill as delete
    _owned(request, project_id)
    try: return delete(project_id, name)
    except ValueError as problem: raise StoreError('validation', str(problem)) from None
    except FileNotFoundError: raise StoreError('not_found', '没有这个 skill') from None


@router.get('/api/projects/{project_id}/agent/memory')
def read_memory(project_id: str, request: Request):
    from services.agent.workdir import read_context, read_memory as load_memory
    _owned(request, project_id)
    data = load_memory(project_id)
    return JSONResponse({**data, 'context': read_context(project_id)}, headers=NO_STORE)


@router.put('/api/projects/{project_id}/agent/memory')
def update_memory(project_id: str, body: MemoryWrite, request: Request):
    from services.agent.workdir import write_memory as save_memory
    _owned(request, project_id)
    try: return JSONResponse(save_memory(project_id, body.markdown), headers=NO_STORE)
    except ValueError as problem: raise StoreError('validation', str(problem)) from None
