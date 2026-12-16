"""Local teaching API: the app, its middleware and error answers, and the course (project) routes. The other routes
live by domain: accounts, visual (Scene Agent), manuscripts (文稿), studio (选题), review (内容审核), activity (任务、用量)."""
from contextlib import asynccontextmanager
import os
from typing import Literal

from fastapi import FastAPI, Request, Depends
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, JSONResponse, FileResponse
from pydantic import Field

from services.api.local import LocalRequestsMiddleware, ORIGINS
from services.api.accounts import access, router as account_routes
from services.api.activity import router as activity_routes
from services.api.common import Body, InvalidInput, evidence_pack, owner, provider_error_status
from services.api.manuscripts import router as manuscript_routes
from services.api.review import router as review_routes
from services.api.studio import router as studio_routes
from services.api.templates import router as template_routes
from services.api.recreate import router as recreate_routes
from services.api.agent_access import router as agent_access_routes
from services.api.agent import router as agent_routes
from services.api.visual import router as visual_routes
from services.visual.store import VisualJobs
from services.visual.course_review import CourseReview
from services.studio.topics import TopicFeeds
from services.studio.breakdowns import Breakdowns
from services.accounts.auth import Accounts
from services.projects.manage import profile
from services.projects.jobs import Jobs
from services.projects.estimates import estimate_project, estimate_retry
from services.projects.store import Store, StoreError
from services.projects.storage import ObjectStore
from services.workflow.providers import ProviderError
from services.projects.store import ROOT


class ScriptBody(Body):
    expected_revision: int = Field(ge=1)
    markdown: str = Field(min_length=1, max_length=24000)


class TemplateChoice(Body):
    expected_revision: int = Field(ge=1)
    template_id: str | None = Field(default=None, max_length=40)  # None: no template
    theme: bool = True  # also switch to the template's theme


class CreateProject(Body):
    title: str = Field(min_length=1, max_length=80)
    source_text: str = Field(min_length=1, max_length=24000)
    manuscript_format: Literal['plain', 'markdown'] = 'plain'
    mode: Literal['script'] = 'script'
    teaching_style: Literal['popular', 'technical'] = 'popular'
    theme_id: str | None = Field(default=None, max_length=40)
    theme_chosen: bool = False  # the person picked theme_id (a template or the agent will not replace it)
    origin: dict | None = None  # how the video was conceived (ideation); checked by services.workflow.ideation
    research: dict | None = None  # the research brief: its facts become the course's evidence pack
    evidence: list[dict] | None = Field(default=None, max_length=40)  # further evidence {text, source?}
    review: bool = False  # require a passed content review even without evidence
    topic_id: str | None = Field(default=None, max_length=40)  # the chosen topic (选题台) the video starts from
    template_id: str | None = Field(default=None, max_length=40)  # the video template it follows (built-in id or own uuid)



class Revision(Body):
    expected_revision: int = Field(ge=1)


class VoiceScene(Revision):
    scene_id: str


class CostEstimate(Revision):
    operation: Literal['voice']
    scenes: list[VoiceScene] = Field(default_factory=list, max_length=20)


class ProjectVoice(Revision):
    speaker: str = Field(min_length=1, max_length=200)


class ProjectTitle(Revision):
    title: str = Field(min_length=1, max_length=80)


class ProjectTheme(Revision):
    theme_id: str = Field(min_length=1, max_length=40)
    accent: str | None = Field(default=None, pattern=r'^#[0-9a-fA-F]{6}$')


class DeleteProject(Revision):
    confirmed: bool



EVENT_TICKS = 600  # one per second: an event stream lasts 10 minutes, then the browser reconnects


def create_app(store=None, *, authentication=True):
    @asynccontextmanager
    async def lifespan(app):
        configured = store
        if configured is None:
            from services.config import load_local_config
            load_local_config()
            dsn = os.getenv('DATABASE_URL')
            if not dsn: raise RuntimeError('Configure DATABASE_URL locally before starting the API')
            configured = Store(dsn, ROOT / 'apps/renderer/public', profile(), objects=ObjectStore.from_env())
        configured.initialize()
        app.state.store = configured
        app.state.authentication = authentication
        app.state.accounts = Accounts(configured)
        app.state.jobs = Jobs(configured, model=os.getenv('DEEPSEEK_MODEL', 'deepseek-flash'))
        app.state.visual = VisualJobs(configured)
        app.state.reviews = CourseReview(configured)
        app.state.topics = TopicFeeds(configured)
        app.state.breakdowns = Breakdowns(configured)
        from services.studio.chosen import Studio
        from services.studio.hotwall import HotWall
        app.state.hotwall = HotWall(configured)
        app.state.studio = Studio(configured)
        from services.agent.sessions import AgentSessions
        from services.api.local import API_PORT
        app.state.agents = AgentSessions(configured, api=f'http://127.0.0.1:{API_PORT}')
        app.state.agents.recover()
        if not os.environ.get('TEST_DATABASE_URL'): app.state.agents.warm_available()
        from services.workflow import usage_log
        usage_log.install(configured)
        try: yield
        finally:
            usage_log.uninstall()
            app.state.agents.close_all()

    app = FastAPI(title='Teaching Projects', lifespan=lifespan, docs_url=None, redoc_url=None,
                  dependencies=[Depends(access)])
    app.state.authentication = authentication
    for routes in (account_routes, visual_routes, manuscript_routes, studio_routes, template_routes, recreate_routes, agent_access_routes, agent_routes, review_routes, activity_routes):
        app.include_router(routes)
    app.add_middleware(CORSMiddleware, allow_origins=sorted(ORIGINS),
                       allow_methods=['GET', 'POST', 'PATCH'], allow_headers=['Content-Type'])
    app.add_middleware(LocalRequestsMiddleware)
    from services.workflow.usage_log import RequestScope
    app.add_middleware(RequestScope)

    @app.exception_handler(ProviderError)
    async def provider_error(request, error):
        """A model or search provider failed (or refused the input): one answer for every route."""
        return JSONResponse({'code': error.code, 'message': str(error)}, status_code=provider_error_status(error.code))

    @app.exception_handler(InvalidInput)
    async def invalid_input(request, error):
        return JSONResponse({'code': 'validation', 'message': str(error)}, status_code=422)

    @app.exception_handler(StoreError)
    async def store_error(request, error):
        status = {'not_found': 404, 'conflict': 409, 'not_ready': 409, 'validation': 422,
                  'assets': 422, 'timing_cache': 422, 'database': 503, 'storage': 503, 'invalid_profile': 503,
                  'unauthorized': 401, 'forbidden': 403, 'rate_limit': 429, 'content_type': 415, 'review_required': 409}.get(error.code, 400)
        response = {'code': error.code, 'message': str(error)}
        if error.code == 'validation':
            response['validation_errors'] = [
                {'path': e['path'], 'code': e['code'], 'message': 'Invalid project field'}
                for e in error.validation_errors[:20]] or [
                    {'path': '/', 'code': 'invalid_draft', 'message': 'Invalid teaching draft'}]
        return JSONResponse(response, status_code=status,
                            headers={'Retry-After':'900'} if error.code=='rate_limit' else None)

    @app.exception_handler(RequestValidationError)
    async def request_error(request, error):
        return JSONResponse({'code': 'validation', 'message': 'Invalid request', 'validation_errors': [
            {'path': '/' + '/'.join(map(str, e['loc'][:-1] if e['type'] == 'extra_forbidden' else e['loc'])),
             'code': e['type'], 'message': 'Invalid request field'}
            for e in error.errors()[:20]]}, status_code=422)

    @app.get('/health')
    def health(request: Request):
        with request.app.state.store.connection() as conn: conn.execute('SELECT 1')
        return {'status': 'ready'}

    @app.get('/health')
    def health(request: Request):
        with request.app.state.store.connection() as conn: conn.execute('SELECT 1')
        return {'status': 'ready'}

    @app.post('/api/projects', status_code=201)
    def create(body: CreateProject, request: Request):
        evidence = evidence_pack(body.research, body.evidence)
        template = None
        if body.template_id is not None:
            from services.studio.templates import Templates
            template = Templates(request.app.state.store).snapshot(owner(request), body.template_id)
        project = request.app.state.store.create_project(body.title, body.source_text,
            owner(request), teaching_style=body.teaching_style, theme_id=body.theme_id if body.theme_id is not None else (template or {}).get('theme'),
            origin=body.origin, evidence=evidence, review_required=body.review, topic_id=body.topic_id, template=template,
            theme_chosen=body.theme_chosen and body.theme_id is not None,
            **({'manuscript_format': 'markdown'} if body.manuscript_format == 'markdown' else {}))
        # Chapters right away (free, local): the workbench opens ready to voice.
        return request.app.state.visual.prepare(project['id'], project['revision'])

    @app.post('/api/projects/{project_id}/script')
    def replace_script(project_id: str, body: ScriptBody, request: Request):
        # The whole storyboard manuscript at once (what an agent writes); chapters are rebuilt from its sections.
        return request.app.state.visual.replace_script(project_id, body.expected_revision, body.markdown)

    @app.post('/api/projects/{project_id}/template')
    def apply_template(project_id: str, body: TemplateChoice, request: Request):
        template = None
        if body.template_id is not None:
            from services.studio.templates import Templates
            template = Templates(request.app.state.store).snapshot(owner(request), body.template_id)
        return request.app.state.visual.set_template(project_id, body.expected_revision, template, theme=body.theme)

    @app.get('/api/projects/{project_id}')
    def get_project(project_id: str, request: Request):
        return request.app.state.store.get_project(project_id)

    @app.get('/api/projects')
    def projects(request: Request):
        return request.app.state.store.list_projects(owner(request))

    @app.get('/api/projects/{project_id}/assets/{asset_id}')
    def media(project_id: str, asset_id: str, request: Request):
        file = request.app.state.store.asset_file(project_id, asset_id)
        mime = {'.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.mp3':'audio/mpeg', '.m4a':'audio/mp4'}.get(file.suffix.lower(), 'audio/wav')
        return FileResponse(file, media_type=mime, headers={'X-Content-Type-Options':'nosniff'})

    @app.get('/api/projects/{project_id}/events')
    async def project_events(project_id: str, request: Request):
        """Server-sent events: `change` whenever the course or one of its jobs changes, so the page refreshes at once
        instead of polling. Ends after 10 minutes; EventSource reconnects by itself."""
        import asyncio, hashlib
        store = request.app.state.store
        store.get_project(project_id)  # 404 before streaming
        def signature():
            with store.connection() as conn:
                row = conn.execute('''SELECT p.revision, p.config->'autopilot' AS pilot,
                    (SELECT string_agg(j.id::text||j.state||j.stage||coalesce(j.heartbeat_at::text,'')||coalesce(j.ended_at::text,''), ',' ORDER BY j.id)
                     FROM jobs j WHERE j.project_id=p.id AND (j.state IN ('queued','running') OR j.ended_at > now() - interval '15 minutes')) AS jobs
                    FROM projects p WHERE p.id=%s''', [project_id]).fetchone()
            return hashlib.sha256(repr(tuple(row.values()) if row else ()).encode()).hexdigest()[:16]
        async def stream():
            last, quiet = None, 0
            for _ in range(EVENT_TICKS):
                if await request.is_disconnected(): return
                current = await asyncio.to_thread(signature)
                if current != last:
                    last, quiet = current, 0
                    yield f'event: change\ndata: {current}\n\n'
                else:
                    quiet += 1
                    if quiet % 15 == 0: yield ': keep-alive\n\n'
                await asyncio.sleep(1)
        return StreamingResponse(stream(), media_type='text/event-stream',
                                 headers={'Cache-Control': 'no-cache, no-store, no-transform', 'X-Accel-Buffering': 'no'})

    @app.get('/api/projects/{project_id}/jobs')
    def project_jobs(project_id: str, request: Request):
        request.app.state.jobs.recover()
        return [public_job(row) for row in request.app.state.jobs.list_project(project_id)]

    @app.patch('/api/projects/{project_id}/voice')
    def project_voice(project_id: str, body: ProjectVoice, request: Request):
        return request.app.state.store.set_voice(project_id, body.expected_revision, body.speaker)

    @app.patch('/api/projects/{project_id}/title')
    def project_title(project_id: str, body: ProjectTitle, request: Request):
        return request.app.state.store.set_title(project_id, body.expected_revision, body.title)

    @app.patch('/api/projects/{project_id}/theme')
    def project_theme(project_id: str, body: ProjectTheme, request: Request):
        # A person on the page picks the theme for good; an agent (a token) only suggests one.
        chosen = None if getattr(request.state, 'token', None) else True
        return request.app.state.store.set_theme(project_id, body.expected_revision, body.theme_id, body.accent, chosen=chosen)

    @app.get('/api/themes')
    def theme_list():
        from services import themes
        return themes.summaries()

    @app.post('/api/projects/{project_id}/delete')
    def delete_project(project_id: str, body: DeleteProject, request: Request):
        request.app.state.store.delete_project(project_id, body.expected_revision, body.confirmed, by=owner(request))
        return {'ok': True}

    def public_job(row):
        keys = ['project_id', 'scene_id', 'kind', 'state', 'stage', 'progress', 'base_revision', 'attempts',
                'cancel_requested', 'created_at', 'started_at', 'ended_at', 'heartbeat_at', 'error', 'result', 'voice_current']
        return {'job_id': row['id'], **{k: row.get(k) for k in keys}}

    @app.post('/api/projects/{project_id}/estimate')
    def project_estimate(project_id: str, body: CostEstimate, request: Request):
        result = estimate_project(request.app.state.store, request.app.state.jobs.model, project_id,
            body.expected_revision, body.operation, [s.model_dump() for s in body.scenes])
        return JSONResponse(result, headers={'Cache-Control': 'no-store'})

    @app.get('/api/jobs/{job_id}/estimate')
    def job_estimate(job_id: str, request: Request):
        return JSONResponse(estimate_retry(request.app.state.store, job_id), headers={'Cache-Control': 'no-store'})

    @app.post('/api/scenes/{scene_id}/timing', status_code=202)
    def timing(scene_id: str, body: Revision, request: Request):
        return public_job(request.app.state.jobs.submit_timing(scene_id, body.expected_revision))

    @app.post('/api/scenes/{scene_id}/voice', status_code=202)
    def voice(scene_id: str, body: Revision, request: Request):
        return public_job(request.app.state.jobs.submit_voice(scene_id, body.expected_revision))

    @app.get('/api/jobs/{job_id}')
    def get_job(job_id: str, request: Request):
        request.app.state.jobs.recover()
        return public_job(request.app.state.jobs.get(job_id))

    @app.post('/api/jobs/{job_id}/cancel')
    def cancel_job(job_id: str, request: Request, body: Body = Body()):
        return public_job(request.app.state.jobs.cancel(job_id))

    @app.post('/api/jobs/{job_id}/retry', status_code=202)
    def retry_job(job_id: str, request: Request, body: Body = Body()):
        return public_job(request.app.state.jobs.retry(job_id))

    return app


app = create_app()
