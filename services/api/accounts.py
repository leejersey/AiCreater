"""Authentication routes and a single deny-by-default resource dependency."""
from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, ConfigDict, Field
import re
from services.accounts.auth import COOKIE, SESSION_SECONDS
from services.accounts.tokens import Tokens
from services.accounts.model_settings import ModelSettings
from services.projects.store import StoreError


class Credentials(BaseModel):
    model_config=ConfigDict(extra='forbid',strict=True)
    username:str=Field(min_length=3,max_length=32)
    password:str=Field(min_length=1,max_length=128)


class PasswordChange(BaseModel):
    model_config=ConfigDict(extra='forbid',strict=True)
    current_password:str=Field(min_length=6,max_length=128)
    new_password:str=Field(min_length=6,max_length=128)


class ModelSettingsBody(BaseModel):
    model_config=ConfigDict(extra='forbid',strict=True)
    base_url:str=Field(min_length=1,max_length=2048)
    api_key:str=Field(default='',max_length=2048,repr=False)
    model:str=Field(min_length=1,max_length=200)


class Empty(BaseModel):
    model_config=ConfigDict(extra='forbid',strict=True)


COURSE_PATHS=('/api/projects/','/api/scenes/','/api/jobs/')

# What an agent's bearer token may call: reads, free edits, local renders, exports and confirmations. Server-paid calls
# (voice, the Agent, content-model calls, paid search) are not here: paid work runs only through a confirmation.
_P='[^/]+'
TOKEN_ROUTES=[(m,re.compile('^'+r+'$')) for m,r in [
    ('GET',r'/api/auth/me'),('GET',r'/api/themes'),('GET',r'/api/templates(/.*)?'),('GET',r'/api/projects(/.*)?'),
    ('GET',r'/api/jobs/'+_P),('GET',r'/api/studio/hot'),('GET',r'/api/confirmations/'+_P),
    ('POST',r'/api/projects'),('POST',r'/api/projects/'+_P+r'/(script|template|review)'),
    ('POST',r'/api/projects/'+_P+r'/visual/(prepare|layout|custom|check|export|edit|layouts/render|layouts/chapters/'+_P+')'),
    ('POST',r'/api/projects/'+_P+r'/visual/chapters/'+_P+r'/(split|merge-next|delete|restore|move)'),
    ('POST',r'/api/projects/'+_P+r'/visual/'+_P+r'/(text|accept|restyle|cancel)'),
    ('POST',r'/api/scenes/'+_P+r'/timing'),('POST',r'/api/confirmations'),('POST',r'/api/confirmations/'+_P+r'/(approve|execute)'),
    ('POST',r'/api/projects/'+_P+r'/recreation/(theme|compare|propose)'),('GET',r'/api/library/examples'),
    ('PATCH',r'/api/projects/'+_P+r'/visual/chapters/'+_P),('PATCH',r'/api/projects/'+_P+r'/(theme|title)'),
]]
PAID_QUERY=('load','force')  # /api/studio/hot?load=1 or force=1 runs a paid search


def token_allowed(method,path,query):
    if method=='GET' and path=='/api/studio/hot' and any(k in query for k in PAID_QUERY): return False
    return any(m==method and r.fullmatch(path) for m,r in TOKEN_ROUTES)


def access(request:Request):
    if not request.app.state.authentication: return
    if request.url.path=='/health': return
    kind=request.headers.get('content-type','').split(';')[0]
    upload=request.method=='POST' and ((request.url.path in ('/api/studio/breakdowns/upload','/api/recreations/upload') and (kind.startswith('video/') or kind=='application/octet-stream'))
        or (re.fullmatch(r'/api/projects/[^/]+/visual/music',request.url.path) is not None and kind.startswith('audio/'))
        or (re.fullmatch(r'/api/projects/[^/]+/visual/overlay-media',request.url.path) is not None and (kind.startswith('image/') or kind.startswith('audio/'))))
    if request.method not in ('GET','HEAD','OPTIONS') and kind!='application/json' and not upload:
        raise StoreError('content_type','写入请求必须为JSON')
    if request.url.path in ('/api/auth/register','/api/auth/login'): return
    bearer=request.headers.get('authorization','')
    if bearer.startswith('Bearer '):
        # An agent (MCP): allowlisted routes only, and a session token only for its own project.
        found=Tokens(request.app.state.store).verify(bearer[7:].strip())
        user=found['user'];request.state.token=found['token']
        if not token_allowed(request.method,request.url.path,request.query_params):
            raise StoreError('forbidden','这个操作不能由 Agent 直接调用；付费操作须经确认')
        project=found['token']['project_id']
        if project and request.url.path.startswith(COURSE_PATHS):request.app.state.accounts.authorize_project(project,request.path_params)
    else:
        user=request.app.state.accounts.current(request.cookies.get(COOKIE))
        request.state.token=None
    request.state.user=user
    from services.workflow.usage_log import request_scope
    scope=request_scope.get()
    if scope is not None: scope['user_id']=user['id']  # content-model calls made for this request are counted as theirs
    # Course resources are checked here by their path (project, scene, job ids); every other domain (选题, 拆解…) checks
    # ownership in its own service, so a path parameter's name never decides which table guards it.
    if request.url.path.startswith(COURSE_PATHS): request.app.state.accounts.authorize(user['id'],request.path_params)


def set_session(response,token):
    # HTTP cookie is intentional only for the existing loopback-only development service.
    response.set_cookie(COOKIE,token,max_age=SESSION_SECONDS,httponly=True,samesite='strict',secure=False,path='/')


router=APIRouter(prefix='/api/auth')

@router.post('/register',status_code=201)
def register(body:Credentials,request:Request,response:Response):
    user,token=request.app.state.accounts.register(body.username,body.password,request.client.host)
    set_session(response,token)
    return user

@router.post('/login')
def login(body:Credentials,request:Request,response:Response):
    user,token=request.app.state.accounts.login(body.username,body.password,request.client.host)
    set_session(response,token)
    return user

@router.get('/model-settings')
def model_settings(request:Request,response:Response):
    response.headers['Cache-Control']='no-store'
    return ModelSettings(request.app.state.store).get(request.state.user['id'])


@router.post('/model-settings')
def save_model_settings(body:ModelSettingsBody,request:Request,response:Response):
    response.headers['Cache-Control']='no-store'
    return ModelSettings(request.app.state.store).save(request.state.user['id'],body.base_url,body.api_key,body.model)


@router.post('/model-settings/clear')
def clear_model_settings(body:Empty,request:Request,response:Response):
    response.headers['Cache-Control']='no-store'
    return ModelSettings(request.app.state.store).clear(request.state.user['id'])


@router.get('/me')
def me(request:Request):
    return request.state.user

@router.post('/logout')
def logout(body:Empty,request:Request,response:Response):
    request.app.state.accounts.logout(request.cookies.get(COOKIE))
    response.delete_cookie(COOKIE,path='/',httponly=True,samesite='strict')
    return {'status':'signed_out'}

@router.post('/password')
def password(body:PasswordChange,request:Request,response:Response):
    token=request.app.state.accounts.change_password(request.state.user['id'],body.current_password,body.new_password,request.client.host)
    set_session(response,token)
    return request.state.user
