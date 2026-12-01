"""选题: the hot wall, the inspiration basket, divergence (queued), topic cards and their batches, chosen topics, the
carried formula, the account's keywords, and 对标拆解 (breakdowns and formulas). Each service checks ownership itself."""
import asyncio
import re
import uuid
from typing import Literal
from urllib.parse import unquote

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse, JSONResponse
from pydantic import Field

from services.api.common import Body, model, outbound, owner
from services.projects.store import StoreError, identifier

router = APIRouter()
NO_STORE = {'Cache-Control': 'no-store'}


class StudioProfile(Body):
    keywords: list[str] = Field(min_length=1, max_length=10)
    daily_auto: bool = False


class TopicStar(Body):
    index: int = Field(ge=0, le=7)
    starred: bool


class BreakdownCreate(Body):
    kind: Literal['link', 'text']
    url: str = Field(default='', max_length=500)
    title: str = Field(default='', max_length=120)
    text: str = Field(default='', max_length=8000)


class FormulaCreate(Body):
    breakdown_ids: list[str] = Field(min_length=1, max_length=5)


class FormulaConfirm(Body):
    formula: dict


class HotRefresh(Body):
    pass


class BasketAdd(Body):
    item: dict


class BasketNote(Body):
    note: str = Field(default='', max_length=60)


class IdeasCreate(Body):
    item_ids: list[str] | None = Field(default=None, max_length=8)
    item: dict | None = None
    label: str = Field(default='', max_length=40)
    persona: dict | None = None
    hint: str = Field(default='', max_length=120)


class TopicArchive(Body):
    archived: bool


class FormulaCarry(Body):
    formula: dict | None = None


class ChooseTopic(Body):
    origin: Literal['card', 'manual', 'article']
    feed_id: str | None = Field(default=None, max_length=40)
    index: int | None = Field(default=None, ge=0, le=20)
    title: str = Field(default='', max_length=160)
    notes: str = Field(default='', max_length=300)
    item_ids: list[str] | None = Field(default=None, max_length=8)
    text: str = Field(default='', max_length=25000)
    formula: dict | None = None


def _ideas(request):
    from services.studio.chosen import IdeaJobs
    return IdeaJobs(request.app.state.store)


# 热点墙 ------------------------------------------------------------------------------------------------------------
@router.get('/api/studio/hot/meta')
def hot_meta(request: Request):
    return JSONResponse(request.app.state.hotwall.meta(owner(request), request.app.state.topics.profile(owner(request))['keywords']), headers=NO_STORE)


@router.get('/api/studio/hot')
def hot_column(request: Request, source: str, category: str = 'ai', window: str = 'week', q: str = '', force: bool = False, load: bool = False):
    if len(q) > 60: raise StoreError('validation', 'q: at most 60 characters')
    keywords = request.app.state.topics.profile(owner(request))['keywords'] if category == 'mine' else ()
    return JSONResponse(request.app.state.hotwall.column(owner(request), source, category, window, query=q.strip(), keywords=keywords,
                                                         force=force, load=load), headers=NO_STORE)


@router.post('/api/studio/hot/refresh')
def hot_refresh(body: HotRefresh, request: Request):
    return request.app.state.hotwall.refresh(owner(request))


@router.get('/api/studio/hot/preview')
def hot_preview(request: Request, url: str):
    from services.studio.hotwall import preview
    return preview(request.app.state.store, url[:300])


# 灵感篮与发散 --------------------------------------------------------------------------------------------------------
@router.get('/api/studio/basket')
def basket(request: Request):
    return request.app.state.studio.basket(owner(request))


@router.post('/api/studio/basket')
def basket_add(body: BasketAdd, request: Request):
    return request.app.state.studio.add(owner(request), body.item)


@router.post('/api/studio/basket/{item_id}/remove')
def basket_remove(item_id: str, request: Request):
    if not re.fullmatch(r'[0-9a-f]{16}|\*', item_id): raise StoreError('not_found', 'not in the basket')
    return request.app.state.studio.remove(owner(request), item_id)


@router.post('/api/studio/basket/{item_id}/note')
def basket_note(item_id: str, body: BasketNote, request: Request):
    if not re.fullmatch(r'[0-9a-f]{16}', item_id): raise StoreError('not_found', 'not in the basket')
    return request.app.state.studio.note(owner(request), item_id, body.note)


@router.post('/api/studio/ideas', status_code=202)
def ideas(body: IdeasCreate, request: Request):
    """Queue a divergence (paid; the runner makes the cards) and return the job to follow."""
    return _ideas(request).enqueue(owner(request), item_ids=body.item_ids, item=body.item, label=body.label, persona=body.persona, hint=body.hint)


@router.get('/api/studio/ideas/latest')
def ideas_latest(request: Request):
    return JSONResponse({'job': _ideas(request).latest(owner(request))}, headers=NO_STORE)


@router.get('/api/studio/ideas/{idea_id}')
def ideas_job(idea_id: str, request: Request):
    return JSONResponse(_ideas(request).get(owner(request), identifier(idea_id)), headers=NO_STORE)


# 选题卡 ------------------------------------------------------------------------------------------------------------
@router.post('/api/studio/topics/{feed_id}/star')
def topics_star(feed_id: str, body: TopicStar, request: Request):
    return request.app.state.topics.star(owner(request), identifier(feed_id), body.index, body.starred)


@router.get('/api/studio/feeds')
def feeds(request: Request):
    return request.app.state.studio.feeds(owner(request))


@router.get('/api/studio/feeds/{feed_id}')
def feed(feed_id: str, request: Request):
    return request.app.state.studio.feed(owner(request), identifier(feed_id))


@router.get('/api/studio/starred')
def starred(request: Request):
    return request.app.state.studio.starred(owner(request))


# 已定选题 ----------------------------------------------------------------------------------------------------------
@router.post('/api/studio/chosen', status_code=201)
def choose(body: ChooseTopic, request: Request):
    studio = request.app.state.studio
    if body.origin == 'card':
        if body.feed_id is None or body.index is None: raise StoreError('validation', 'feed_id and index are required')
        return studio.choose_card(owner(request), identifier(body.feed_id), body.index, body.formula)
    if body.origin == 'manual': return studio.choose_manual(owner(request), body.title, body.notes, body.item_ids, body.formula)
    return studio.choose_article(owner(request), body.title, body.text)


@router.get('/api/studio/chosen')
def chosen(request: Request, q: str = '', archived: bool = False):
    return request.app.state.studio.chosen(owner(request), q=q, archived=archived)


@router.get('/api/studio/chosen/{topic_id}')
def chosen_one(topic_id: str, request: Request, article: bool = False):
    return request.app.state.studio.get(owner(request), identifier(topic_id), with_article=article)


@router.post('/api/studio/chosen/{topic_id}/archive')
def chosen_archive(topic_id: str, body: TopicArchive, request: Request):
    return request.app.state.studio.archive(owner(request), identifier(topic_id), body.archived)


@router.post('/api/studio/chosen/{topic_id}/delete')
def chosen_delete(topic_id: str, request: Request):
    return request.app.state.studio.delete(owner(request), identifier(topic_id))


@router.get('/api/studio/formula/carry')
def formula_carried(request: Request):
    return request.app.state.studio.carried(owner(request))


@router.post('/api/studio/formula/carry')
def formula_carry(body: FormulaCarry, request: Request):
    return request.app.state.studio.carry(owner(request), body.formula)


@router.get('/api/studio/profile')
def profile(request: Request):
    return request.app.state.topics.profile(owner(request))


@router.post('/api/studio/profile')
def profile_save(body: StudioProfile, request: Request):
    return request.app.state.topics.save_profile(owner(request), body.keywords, body.daily_auto)


# 对标拆解 ----------------------------------------------------------------------------------------------------------
@router.post('/api/studio/breakdowns/upload', status_code=201)
async def breakdown_upload(request: Request):
    """A video as the raw request body (Content-Type video/*, X-Filename URL-encoded), streamed to disk."""
    from starlette.concurrency import run_in_threadpool
    from starlette.requests import ClientDisconnect
    from services.studio import breakdowns as bd
    kind = request.headers.get('content-type', '').split(';')[0]
    filename = unquote(request.headers.get('x-filename', ''))[:160] or '上传的视频'
    ext = bd.VIDEO_TYPES.get(kind) or next((e for e in bd.VIDEO_TYPES.values() if filename.lower().endswith(e)), None)
    if not ext: raise StoreError('content_type', '只支持 mp4、mov、webm、mkv 视频')
    target = bd.WORK / 'uploads'; target.mkdir(parents=True, exist_ok=True)
    path = target / f'{uuid.uuid4()}{ext}'
    size, deadline = 0, asyncio.get_running_loop().time() + 600
    try:
        with path.open('xb') as out:
            async for chunk in request.stream():
                size += len(chunk)
                if size > bd.MAX_UPLOAD: raise StoreError('validation', '视频不能超过 200MB')
                if asyncio.get_running_loop().time() > deadline: raise StoreError('validation', '上传超时')
                out.write(chunk)
        if size == 0: raise StoreError('validation', '没有收到视频内容')
        return await run_in_threadpool(request.app.state.breakdowns.from_upload, owner(request), path, filename)
    except ClientDisconnect:  # the upload was cut off: nothing to keep, nobody to answer
        path.unlink(missing_ok=True)
        return JSONResponse({'code': 'validation', 'message': '上传中断'}, status_code=400)
    except BaseException:
        path.unlink(missing_ok=True)
        raise


@router.post('/api/studio/breakdowns', status_code=201)
def breakdown_create(body: BreakdownCreate, request: Request):
    if body.kind == 'text': return request.app.state.breakdowns.from_text(owner(request), body.title, body.text)
    with outbound(60) as client:
        return request.app.state.breakdowns.from_link(owner(request), body.url.strip(), client)


@router.get('/api/studio/breakdowns')
def breakdowns(request: Request):
    return request.app.state.breakdowns.list(owner(request))


@router.get('/api/studio/breakdowns/{breakdown_id}')
def breakdown(breakdown_id: str, request: Request):
    return request.app.state.breakdowns.get(owner(request), identifier(breakdown_id))


@router.post('/api/studio/breakdowns/{breakdown_id}/retry')
def breakdown_retry(breakdown_id: str, request: Request):
    return request.app.state.breakdowns.retry(owner(request), identifier(breakdown_id))


@router.post('/api/studio/breakdowns/{breakdown_id}/delete')
def breakdown_delete(breakdown_id: str, request: Request):
    return request.app.state.breakdowns.delete(owner(request), identifier(breakdown_id))


@router.get('/api/studio/breakdowns/{breakdown_id}/frames/{name}')
def breakdown_frame(breakdown_id: str, name: str, request: Request):
    if not re.fullmatch(r'frame-[0-9.]+\.jpg', name): raise StoreError('not_found', '没有这张关键帧')
    path = request.app.state.breakdowns.frame_file(owner(request), identifier(breakdown_id), name)
    return FileResponse(path, media_type='image/jpeg', headers={'X-Content-Type-Options': 'nosniff'})


@router.post('/api/studio/formulas', status_code=201)
def formula_create(body: FormulaCreate, request: Request):
    llm, user_id = model(request)
    with outbound() as client:
        return request.app.state.breakdowns.formula(user_id, [identifier(i) for i in body.breakdown_ids], llm, client)


@router.post('/api/studio/formulas/{formula_id}/delete')
def formula_delete(formula_id: str, request: Request):
    return request.app.state.breakdowns.delete_formula(owner(request), identifier(formula_id))


@router.post('/api/studio/formulas/{formula_id}/confirm')
def formula_confirm(formula_id: str, body: FormulaConfirm, request: Request):
    return request.app.state.breakdowns.confirm_formula(owner(request), identifier(formula_id), body.formula)
