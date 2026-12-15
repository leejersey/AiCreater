"""任务与用量: what is running for the account (also as server-sent events for the task tray) and what it has used."""
import asyncio
import hashlib
import json
import re

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, StreamingResponse

from services.api.common import owner
from services.projects import activity
from services.projects.store import StoreError

router = APIRouter()
TICKS = 600  # one per second: a stream lasts 10 minutes, then EventSource reconnects by itself


@router.get('/api/tasks')
def account_tasks(request: Request):
    return JSONResponse(activity.tasks(request.app.state.store, owner(request)), headers={'Cache-Control': 'no-store'})


@router.get('/api/tasks/events')
async def account_task_events(request: Request):
    """Server-sent events: `tasks` with the whole list whenever it changes (checked every second on the server)."""
    store, user = request.app.state.store, owner(request)

    async def stream():
        last, quiet = None, 0
        for _ in range(TICKS):
            if await request.is_disconnected(): return
            current = await asyncio.to_thread(activity.tasks, store, user)
            text = json.dumps(current, ensure_ascii=False, default=str)
            digest = hashlib.sha256(text.encode()).hexdigest()
            if digest != last:
                last, quiet = digest, 0
                yield f'event: tasks\ndata: {text}\n\n'
            else:
                quiet += 1
                if quiet % 15 == 0: yield ': keep-alive\n\n'
            await asyncio.sleep(1)
    return StreamingResponse(stream(), media_type='text/event-stream', headers={'Cache-Control': 'no-cache, no-store, no-transform', 'X-Accel-Buffering': 'no'})


@router.get('/api/usage')
def account_usage(request: Request):
    return JSONResponse(activity.usage(request.app.state.store, owner(request)), headers={'Cache-Control': 'no-store'})


@router.get('/api/usage/estimate')
def account_usage_estimate(request: Request, kinds: str = ''):
    chosen = [k for k in kinds.split(',') if re.fullmatch(r'[a-z_]{1,40}', k)][:5]
    if not chosen: raise StoreError('validation', 'kinds must name 1–5 call kinds')
    return activity.estimate(request.app.state.store, owner(request), chosen)
