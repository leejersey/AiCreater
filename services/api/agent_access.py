"""Agents' access: personal tokens (个人中心) and confirmations of paid work asked for by an agent."""
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import Field

from services.accounts.confirmations import Confirmations
from services.accounts.tokens import Tokens
from services.api.common import Body, owner
from services.projects.store import StoreError

router = APIRouter()
NO_STORE = {'Cache-Control': 'no-store'}


class TokenCreate(Body):
    name: str = Field(min_length=1, max_length=40)
    paid: bool = False  # the agent's client confirms paid work itself (its own approval prompt is the human check)


class ConfirmationCreate(Body):
    project_id: str = Field(min_length=1, max_length=40)
    action: str = Field(min_length=1, max_length=20)
    params: dict = Field(default_factory=dict)


def _human(request):
    if getattr(request.state, 'token', None): raise StoreError('forbidden', '令牌只能在网页上管理')


@router.get('/api/tokens')
def tokens(request: Request):
    _human(request)
    return JSONResponse({'tokens': Tokens(request.app.state.store).list(owner(request))}, headers=NO_STORE)


@router.post('/api/tokens', status_code=201)
def create_token(body: TokenCreate, request: Request):
    _human(request)
    return JSONResponse(Tokens(request.app.state.store).create_personal(owner(request), body.name, body.paid), status_code=201, headers=NO_STORE)


@router.post('/api/tokens/{token_id}/revoke')
def revoke_token(token_id: str, request: Request):
    _human(request)
    return Tokens(request.app.state.store).revoke(owner(request), token_id)


@router.post('/api/confirmations', status_code=201)
def ask(body: ConfirmationCreate, request: Request):
    token = getattr(request.state, 'token', None)
    if token and token['project_id'] and token['project_id'] != body.project_id: raise StoreError('not_found', '项目不存在')
    return Confirmations(request.app.state.store).create(owner(request), body.project_id, body.action, body.params)


@router.get('/api/confirmations/{confirmation_id}')
def confirmation(confirmation_id: str, request: Request):
    return JSONResponse(Confirmations(request.app.state.store).get(owner(request), confirmation_id), headers=NO_STORE)


@router.get('/api/projects/{project_id}/confirmations')
def pending(project_id: str, request: Request):
    return JSONResponse({'confirmations': Confirmations(request.app.state.store).pending(owner(request), project_id)}, headers=NO_STORE)


@router.post('/api/confirmations/{confirmation_id}/approve')
def approve(confirmation_id: str, body: Body, request: Request):
    # A person on the web page; or a personal token with paid access (its client asked the person before this call).
    token = getattr(request.state, 'token', None)
    if token and not (token['kind'] == 'personal' and token['paid']):
        raise StoreError('forbidden', '需要你在网页上确认这个付费操作')
    return Confirmations(request.app.state.store).decide(owner(request), confirmation_id, True)


@router.post('/api/confirmations/{confirmation_id}/reject')
def reject(confirmation_id: str, body: Body, request: Request):
    _human(request)
    return Confirmations(request.app.state.store).decide(owner(request), confirmation_id, False)


@router.post('/api/confirmations/{confirmation_id}/execute')
def execute(confirmation_id: str, body: Body, request: Request):
    return Confirmations(request.app.state.store).execute(owner(request), confirmation_id)


@router.get('/api/agent/connect')
def connect_info(request: Request):
    """What a local agent client needs to start our MCP server: this checkout's Python, its root and the API address."""
    _human(request)
    from services.api.local import API_PORT
    from services.projects.store import ROOT
    return {'python': str(ROOT / '.venv/bin/python'), 'root': str(ROOT), 'api': f'http://127.0.0.1:{API_PORT}'}
