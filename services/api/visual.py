"""Project-scoped Scene Agent jobs and course export; generated source is served only as text."""
import hashlib
import re

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from services.projects.store import StoreError

router=APIRouter(prefix='/api/projects/{project_id}/visual')


class Body(BaseModel):
    model_config=ConfigDict(extra='forbid',strict=True)


class Revision(Body):
    expected_revision:int=Field(ge=1)


class AgentRun(Revision):
    scene_id:str=Field(min_length=1,max_length=80)
    confirmed:bool
    max_turns:int
    revise:str|None=Field(default=None,min_length=1,max_length=80)  # an earlier passed Agent job of this chapter
    feedback:str|None=Field(default=None,min_length=1,max_length=2000)


class Approval(Body):
    confirmed:bool
    sha256:str=Field(pattern='^[a-f0-9]{64}$')


class Export(Revision):
    confirmed:bool


class ChapterText(Revision):
    narration:str=Field(min_length=1,max_length=800)


class ChapterSplit(Revision):
    at:int=Field(ge=1,le=799)


class ChapterDelete(Revision):
    confirmed:bool


class AutopilotStart(Revision):
    confirmed:bool
    max_turns:int=0
    mode:str=Field(default='agent',pattern='^(agent|layout)$')


class ChapterRestore(Revision):
    at:int=Field(ge=0,le=19)


class LayoutFill(Body):
    confirmed:bool


class LayoutChoice(Body):
    layout:str=Field(min_length=1,max_length=40)
    content:dict


class LayoutRun(Revision):
    scene_id:str=Field(min_length=1,max_length=80)
    layout:str|None=Field(default=None,min_length=1,max_length=40)  # default: the chapter's entry in the layout plan
    content:dict|None=None


class TextEdit(Revision):
    content:dict


class EditPatch(Revision):
    chapters:dict|None=None
    bgm:dict|None=Field(default=None)
    caption:dict|None=None
    overlays:list[dict]|None=None
    clear:list[str]=Field(default_factory=list,max_length=3)  # 'bgm' / 'caption' / 'overlays' to remove


class ChapterMove(Revision):
    to:int=Field(ge=0,le=19)


class SceneSource(Body):
    scene_id:str=Field(min_length=1,max_length=80)
    source:str=Field(min_length=1,max_length=204800)


class CustomRun(Revision):
    scene_id:str=Field(min_length=1,max_length=80)
    source:str=Field(min_length=1,max_length=204800)


@router.get('')
def listing(project_id:str,request:Request):
    return JSONResponse({'jobs':request.app.state.visual.list(project_id)},headers={'Cache-Control':'no-store'})


@router.post('/prepare')
def prepare(project_id:str,body:Revision,request:Request):
    return request.app.state.visual.prepare(project_id,body.expected_revision)


@router.patch('/chapters/{scene_id}')
def edit_chapter(project_id:str,scene_id:str,body:ChapterText,request:Request):
    return request.app.state.visual.edit_chapter(project_id,body.expected_revision,scene_id,body.narration)


@router.post('/chapters/{scene_id}/split')
def split_chapter(project_id:str,scene_id:str,body:ChapterSplit,request:Request):
    return request.app.state.visual.split_chapter(project_id,body.expected_revision,scene_id,body.at)


@router.post('/chapters/{scene_id}/merge-next')
def merge_next_chapter(project_id:str,scene_id:str,body:Revision,request:Request):
    return request.app.state.visual.merge_next_chapter(project_id,body.expected_revision,scene_id)


@router.get('/costs')
def costs(project_id:str,request:Request):
    from services.visual.costs import course_costs
    return JSONResponse(course_costs(request.app.state.store,project_id),headers={'Cache-Control':'no-store'})


@router.get('/autopilot')
def autopilot_plan(project_id:str,request:Request):
    from services.visual.autopilot import Autopilot
    return JSONResponse(Autopilot(request.app.state.store).plan(project_id),headers={'Cache-Control':'no-store'})


@router.post('/autopilot')
def autopilot_start(project_id:str,body:AutopilotStart,request:Request):
    from services.visual.autopilot import Autopilot
    return Autopilot(request.app.state.store).start(project_id,body.expected_revision,body.confirmed,body.max_turns,body.mode)


@router.post('/autopilot/stop')
def autopilot_stop(project_id:str,body:Body,request:Request):
    from services.visual.autopilot import Autopilot
    return Autopilot(request.app.state.store).stop(project_id)


@router.post('/chapters/{scene_id}/restore')
def restore_chapter(project_id:str,scene_id:str,body:ChapterRestore,request:Request):
    return request.app.state.visual.restore_chapter(project_id,body.expected_revision,scene_id,body.at)


@router.post('/chapters/{scene_id}/delete')
def delete_chapter(project_id:str,scene_id:str,body:ChapterDelete,request:Request):
    return request.app.state.visual.delete_chapter(project_id,body.expected_revision,scene_id,body.confirmed)


@router.get('/layouts')
def layout_plan(project_id:str,request:Request):
    from services.visual.layout_fill import public_plan
    return JSONResponse(public_plan(request.app.state.store.get_project(project_id)),headers={'Cache-Control':'no-store'})


@router.get('/live-scenes')
def live_scenes(project_id:str,request:Request):
    """Compiled browser-runnable 30fps live preview scenes (custom workspace TSX, layout plan, or smart auto-layout)."""
    from services.visual.live_scenes import build_live_scenes
    project=request.app.state.store.get_project(project_id)
    return JSONResponse(build_live_scenes(project),headers={'Cache-Control':'no-store'})


@router.post('/layouts/fill')
def layout_fill(project_id:str,body:LayoutFill,request:Request):
    """One content-model call (billed): a layout and on-screen words for every chapter, kept as the plan."""
    from services.api.common import model,outbound
    from services.visual import layout_fill as lf
    if body.confirmed is not True:raise StoreError('validation','按版式填写画面会调用一次模型（计费），请确认')
    llm,user_id=model(request)
    with outbound() as client:
        return lf.fill(request.app.state.store,llm,client,project_id,user_id)


@router.post('/layouts/chapters/{scene_id}')
def layout_chapter(project_id:str,scene_id:str,body:LayoutChoice,request:Request):
    from services.visual.layout_fill import set_chapter
    return set_chapter(request.app.state.store,project_id,scene_id,body.layout,body.content)


@router.post('/layout',status_code=202)
def layout(project_id:str,body:LayoutRun,request:Request):
    """Draws one chapter with a layout (free): the given layout and content, or the chapter's plan entry."""
    layout_id,content=body.layout,body.content
    if layout_id is None or content is None:
        project=request.app.state.store.get_project(project_id)
        entry=((project['config'].get('layout_plan') or {}).get('chapters') or {}).get(body.scene_id)
        if not entry:raise StoreError('not_ready','这一章还没有版式，请先「按版式填写」或手动选一个版式')
        layout_id,content=entry['layout'],entry['content']
    return request.app.state.visual.layout(project_id,body.scene_id,body.expected_revision,layout_id,content)


@router.post('/layouts/render',status_code=202)
def layouts_render(project_id:str,body:Revision,request:Request):
    """Draws every voiced chapter that has a plan entry (free). Chapters still waiting for voice are listed."""
    from services.visual.layout_fill import public_plan
    project=request.app.state.store.get_project(project_id)
    plan=public_plan(project)
    submitted,skipped=[],[]
    for scene,entry in zip(project['scenes'],plan['chapters']):
        if not entry.get('layout'):skipped.append({'scene_id':scene['id'],'reason':'no_layout'});continue
        if scene['state']!='ready':skipped.append({'scene_id':scene['id'],'reason':'needs_voice'});continue
        job=request.app.state.visual.layout(project_id,scene['id'],body.expected_revision,entry['layout'],entry['content'])
        submitted.append(job['id'])
    return {'submitted':submitted,'skipped':skipped}


@router.post('/edit')
def edit(project_id:str,body:EditPatch,request:Request):
    """Holds, transitions, music volume, caption style, and overlay tracks (a new revision: earlier exports are no longer current)."""
    patch={k:v for k,v in (('chapters',body.chapters),('bgm',body.bgm),('caption',body.caption),('overlays',body.overlays)) if v is not None}
    for key in body.clear:
        if key not in ('bgm','caption','overlays'):raise StoreError('validation','clear 只能是 bgm、caption 或 overlays')
        patch[key]=None
    return request.app.state.visual.set_edit(project_id,body.expected_revision,patch)


@router.post('/chapters/{scene_id}/move')
def move_chapter(project_id:str,scene_id:str,body:ChapterMove,request:Request):
    return request.app.state.visual.move_chapter(project_id,body.expected_revision,scene_id,body.to)


MUSIC_TYPES={'audio/mpeg':'.mp3','audio/mp3':'.mp3','audio/wav':'.wav','audio/x-wav':'.wav','audio/mp4':'.m4a','audio/x-m4a':'.m4a','audio/aac':'.aac','audio/ogg':'.ogg'}
MUSIC_MIMES={'.mp3':'audio/mpeg','.wav':'audio/wav','.m4a':'audio/mp4','.aac':'audio/aac','.ogg':'audio/ogg'}
IMAGE_TYPES={'image/png':'.png','image/jpeg':'.jpg','image/jpg':'.jpg','image/webp':'.webp','image/gif':'.gif'}
OVERLAY_MIMES={**MUSIC_MIMES,'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif'}
OVERLAY_FILE_RE=re.compile(r'^(media|sfx)-[a-f0-9]{12}\.(png|jpg|webp|gif|mp3|wav|m4a|aac|ogg)$')
MAX_MUSIC=20*1024*1024


@router.post('/overlay-media')
async def upload_overlay_media(project_id:str,request:Request):
    """Uploads an image sticker/B-roll or SFX audio file (<=20MB) for the project's overlay tracks."""
    from services.visual.scene_check import CHECK_ROOT
    ctype=request.headers.get('content-type','').split(';')[0].strip().lower()
    if ctype in IMAGE_TYPES:
        ext,prefix,kind=IMAGE_TYPES[ctype],'media','image'
    elif ctype in MUSIC_TYPES:
        ext,prefix,kind=MUSIC_TYPES[ctype],'sfx','sfx'
    else:
        raise StoreError('content_type','只支持 png/jpg/webp/gif 图片或 mp3/wav/m4a/aac/ogg 音效')
    request.app.state.store.get_project(project_id)
    folder=CHECK_ROOT/project_id;folder.mkdir(parents=True,exist_ok=True)
    temp=folder/f'.upload-ov-{hashlib.sha256(f"{project_id}-{ctype}".encode()).hexdigest()[:8]}{ext}'
    digest,size=hashlib.sha256(),0
    try:
        with temp.open('wb') as out:
            async for chunk in request.stream():
                size+=len(chunk)
                if size>MAX_MUSIC:raise StoreError('validation','叠加素材不能超过 20MB')
                digest.update(chunk);out.write(chunk)
        if size==0:raise StoreError('validation','没有收到文件内容')
        sha=digest.hexdigest()
        name=f'{prefix}-{sha[:12]}{ext}'
        temp.replace(folder/name)
        return {'file':name,'sha256':sha,'kind':kind,'url':f'/api/projects/{project_id}/visual/overlay-media/{name}'}
    finally:temp.unlink(missing_ok=True)


@router.get('/overlay-media/{filename}')
def get_overlay_media(project_id:str,filename:str,request:Request):
    """Serves an uploaded overlay image or SFX audio file for live preview."""
    from services.visual.scene_check import CHECK_ROOT
    if not OVERLAY_FILE_RE.fullmatch(filename):raise StoreError('not_found','素材不存在')
    request.app.state.store.get_project(project_id)
    folder=(CHECK_ROOT/project_id).resolve()
    path=(folder/filename).resolve()
    if path.parent!=folder or not path.is_file() or path.is_symlink():raise StoreError('not_found','素材不存在')
    return FileResponse(path,media_type=OVERLAY_MIMES.get(path.suffix.lower(),'application/octet-stream'),
                        headers={'Cache-Control':'private, max-age=3600','X-Content-Type-Options':'nosniff'})


@router.get('/music')
def get_music(project_id:str,request:Request):
    """Serves the project's uploaded background music for live timeline preview."""
    from services.visual.scene_check import CHECK_ROOT
    project=request.app.state.store.get_project(project_id)
    bgm=(project['config'].get('edit') or {}).get('bgm')
    if not bgm or not isinstance(bgm.get('file'),str):raise StoreError('not_found','还没有上传背景音乐')
    folder=(CHECK_ROOT/project_id).resolve()
    path=(folder/bgm['file']).resolve()
    if path.parent!=folder or not path.is_file() or path.is_symlink():raise StoreError('not_found','背景音乐文件不存在')
    digest=hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda:stream.read(1024*1024),b''):digest.update(chunk)
    if bgm.get('sha256') and digest.hexdigest()!=bgm['sha256']:raise StoreError('assets','背景音乐文件校验失败')
    return FileResponse(path,media_type=MUSIC_MIMES.get(path.suffix.lower(),'audio/mpeg'),
                        headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})


@router.post('/music')
async def music(project_id:str,request:Request,expected_revision:int):
    """Background music as the raw request body (Content-Type audio/*), up to 20 MB; stored with the project's agent files."""
    import asyncio as _asyncio
    from starlette.concurrency import run_in_threadpool
    from services.visual.scene_check import CHECK_ROOT
    ext=MUSIC_TYPES.get(request.headers.get('content-type','').split(';')[0])
    if not ext:raise StoreError('content_type','只支持 mp3、wav、m4a、aac、ogg')
    folder=CHECK_ROOT/project_id;folder.mkdir(parents=True,exist_ok=True)
    temp=folder/f'.upload-{hashlib.sha256(project_id.encode()).hexdigest()[:8]}{ext}'
    digest,size=hashlib.sha256(),0
    try:
        with temp.open('wb') as out:
            async for chunk in request.stream():
                size+=len(chunk)
                if size>MAX_MUSIC:raise StoreError('validation','背景音乐不能超过 20MB')
                digest.update(chunk);out.write(chunk)
        if size==0:raise StoreError('validation','没有收到音频内容')
        name=f'music-{digest.hexdigest()[:12]}{ext}';temp.replace(folder/name)
        return await run_in_threadpool(request.app.state.visual.set_music,project_id,expected_revision,name,digest.hexdigest())
    finally:temp.unlink(missing_ok=True)


@router.post('/check')
def check_scene(project_id:str,body:SceneSource,request:Request):
    """Runs the gates on scene source (free, local, about half a minute) without publishing: the audit and stills."""
    from services.visual.scene_check import check
    return check(request.app.state.store,project_id,body.scene_id,body.source)


@router.post('/custom',status_code=202)
def custom_scene(project_id:str,body:CustomRun,request:Request):
    """Draws a voiced chapter from scene source an agent wrote (free): gated, rendered and published like any version."""
    return request.app.state.visual.custom(project_id,body.scene_id,body.expected_revision,body.source)


@router.post('/{visual_id}/text',status_code=202)
def edit_text(project_id:str,visual_id:str,body:TextEdit,request:Request):
    """New on-screen words for a passed version (free, no model): re-checked and re-rendered."""
    return request.app.state.visual.edit_text(project_id,visual_id,body.expected_revision,body.content)


@router.post('/agent',status_code=202)
def agent(project_id:str,body:AgentRun,request:Request):
    return request.app.state.visual.agent(project_id,body.scene_id,body.expected_revision,body.confirmed,body.max_turns,body.revise,body.feedback)


@router.post('/export',status_code=202)
def export(project_id:str,body:Export,request:Request):
    return request.app.state.visual.export(project_id,body.expected_revision,body.confirmed)


@router.post('/{visual_id}/restyle',status_code=202)
def restyle(project_id:str,visual_id:str,body:Revision,request:Request):
    return request.app.state.visual.restyle(project_id,visual_id,body.expected_revision)


@router.post('/{visual_id}/accept')
def accept(project_id:str,visual_id:str,body:Approval,request:Request):
    return request.app.state.visual.accept(project_id,visual_id,body.confirmed,body.sha256)


@router.post('/{visual_id}/cancel')
def cancel(project_id:str,visual_id:str,body:Body,request:Request):
    return request.app.state.visual.cancel(project_id,visual_id)


LIVE_DIR=re.compile(r'[0-9a-f]{12}');LIVE_FRAME=re.compile(r'frame-\d{4}\.png')


def _live_stills(project_id,visual_id,request):
    """The stills directory of the newest render of a running Agent job, or None."""
    from services.visual.worker import job_directory
    job=request.app.state.visual.get_raw(project_id,visual_id)
    if job['kind']!='agent' or job['state']!='running':return None
    root=job_directory(job['id'])/'workspace'/'stills'
    if not root.is_dir() or root.is_symlink():return None
    renders=[d for d in root.iterdir() if LIVE_DIR.fullmatch(d.name) and d.is_dir() and not d.is_symlink()]
    return max(renders,key=lambda d:d.stat().st_mtime) if renders else None


@router.get('/{visual_id}/live')
def live(project_id:str,visual_id:str,request:Request):
    """While an Agent job runs: its newest rendered frames (start, middle, end), for the progress view."""
    newest=_live_stills(project_id,visual_id,request)
    frames=sorted(f.name for f in newest.iterdir() if LIVE_FRAME.fullmatch(f.name)) if newest else []
    pick=sorted({frames[0],frames[len(frames)//2],frames[-1]}) if frames else []
    return JSONResponse({'frames':[f'{newest.name}/{f}' for f in pick]},headers={'Cache-Control':'no-store'})


@router.get('/{visual_id}/live/{render}/{frame}')
def live_frame(project_id:str,visual_id:str,render:str,frame:str,request:Request):
    if not LIVE_DIR.fullmatch(render) or not LIVE_FRAME.fullmatch(frame):raise StoreError('not_found','Frame not found')
    newest=_live_stills(project_id,visual_id,request)
    if newest is None:raise StoreError('not_found','Frame not found')
    path=newest.parent/render/frame
    if path.is_symlink() or not path.is_file() or not path.resolve().is_relative_to(newest.parent.resolve()) or path.stat().st_size>16*1024**2:
        raise StoreError('not_found','Frame not found')
    return FileResponse(path,media_type='image/png',headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})


@router.get('/{visual_id}/files/{name:path}')
def file(project_id:str,visual_id:str,name:str,request:Request):
    from services.visual.worker import PUBLIC_FILE,local_file
    if not PUBLIC_FILE.fullmatch(name):
        raise StoreError('not_found','Visual file not found')
    job=request.app.state.visual.get_raw(project_id,visual_id)
    if job['kind'] not in ('agent','export','restyle'):raise StoreError('not_found','Visual file not found')
    if job['state']!='succeeded':raise StoreError('not_ready','Visual file is not published')
    checksum=(job.get('result') or {}).get('_files',{}).get(name)
    if not isinstance(checksum,str):raise StoreError('not_found','Visual file not found')
    try:path=local_file(request.app.state.store.objects,job,name)
    except (OSError,ValueError):raise StoreError('assets','Visual file integrity check failed') from None
    digest=hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda:stream.read(1024*1024),b''):digest.update(chunk)
    if digest.hexdigest()!=checksum:
        raise StoreError('assets','Visual file integrity check failed')
    media='text/plain; charset=utf-8' if name.endswith(('.txt','.srt')) else 'image/png' if name.endswith('.png') else 'video/mp4'
    # Captions are burned into video.mp4; a same-stem .srt next to it makes players show them twice.
    return FileResponse(path,media_type=media,filename={'video.mp4':'video.mp4','video.srt':'captions.srt'}.get(name),
                        headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"})
