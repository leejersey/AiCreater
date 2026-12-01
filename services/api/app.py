"""Local teaching API: accounts, projects, voice and timing jobs, and the visual (Scene Agent) routes."""
from contextlib import asynccontextmanager
import os
import re
from typing import Literal

import httpx
from fastapi import FastAPI, Request, Depends
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, JSONResponse, FileResponse
from pydantic import BaseModel, ConfigDict, Field

from services.api.local import LocalRequestsMiddleware, ORIGINS
from services.api.accounts import access, router as account_routes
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
from services.accounts.model_settings import resolve_llm
from services.workflow.manuscript import (
    convert_article_to_manuscript,
    critique_manuscript,
    generate_hooks,
    generate_manuscript,
    generate_publish_kit,
    polish_manuscript,
    rewrite_section,
)
from services.workflow import ideation
from services.workflow import research as hotspot_research
from services.workflow import trends as hotspot_trends
from services.workflow.providers import ProviderError
from services.projects.store import ROOT


class Body(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)


class GenerateManuscript(Body):
    title: str = Field(min_length=1, max_length=80)
    audience: str = Field(default='', max_length=80)
    duration_hint: str = Field(default='', max_length=40)
    outline: str = Field(default='', max_length=1000)
    manuscript_format: Literal['plain', 'markdown'] = 'plain'
    teaching_style: Literal['popular', 'technical'] = 'popular'
    plan: dict | None = None  # {angle, outline} from ideation; checked by services.workflow.ideation
    research: dict | None = None  # validated ResearchBrief from hotspot deconstruction
    persona: dict | None = None  # optional creator voice/persona profile
    formula: dict | None = None  # a confirmed viral formula from the breakdown library


class IdeaContext(Body):
    topic: str = Field(min_length=1, max_length=80)
    notes: str = Field(default='', max_length=300)
    audience: str = Field(default='', max_length=80)
    duration_hint: str = Field(default='', max_length=40)
    teaching_style: Literal['popular', 'technical'] = 'popular'
    research: dict | None = None
    persona: dict | None = None
    formula: dict | None = None


class ResearchSearch(Body):
    query: str = Field(min_length=1, max_length=120)
    platforms: list[str] = Field(default_factory=lambda: ['all'], max_length=9)
    time_range: Literal['day', 'week', 'month'] = 'week'
    max_results: int = Field(default=8, ge=1, le=12)


class ResearchExtract(Body):
    url: str = Field(min_length=8, max_length=500)


class ResearchAnalyze(Body):
    topic: str = Field(default='', max_length=80)
    sources: list[dict] = Field(min_length=1, max_length=5)
    viral_style: Literal['balanced', 'short_video', 'deep_article', 'myth_bust'] = 'balanced'


class ResearchPitches(Body):
    topic: str = Field(default='', max_length=80)
    brief: dict


class ManuscriptHooks(Body):
    title: str = Field(default='', max_length=80)
    source_text: str = Field(min_length=1, max_length=24000)
    research: dict | None = None
    persona: dict | None = None


class ManuscriptPolish(Body):
    source_text: str = Field(min_length=1, max_length=24000)
    manuscript_format: Literal['plain', 'markdown'] = 'markdown'
    persona: dict | None = None
    instruction: str = Field(default='', max_length=300)


class ManuscriptRewriteSection(Body):
    title: str = Field(default='', max_length=80)
    source_text: str = Field(min_length=1, max_length=24000)
    section_id: str = Field(min_length=1, max_length=32)
    instruction: str = Field(min_length=1, max_length=300)
    research: dict | None = None
    persona: dict | None = None


class ManuscriptCritique(Body):
    title: str = Field(default='', max_length=80)
    source_text: str = Field(min_length=1, max_length=24000)
    manuscript_format: Literal['plain', 'markdown'] = 'markdown'


class ManuscriptPublishKit(Body):
    title: str = Field(default='', max_length=80)
    source_text: str = Field(min_length=1, max_length=24000)
    platform: Literal['general', 'douyin', 'xiaohongshu', 'bilibili', 'wechat'] = 'general'


class ManuscriptFromArticle(Body):
    article_text: str = Field(min_length=20, max_length=25000)
    title: str = Field(default='', max_length=80)
    duration_hint: str = Field(default='3分钟', max_length=40)
    teaching_style: Literal['popular', 'technical'] = 'popular'
    manuscript_format: Literal['plain', 'markdown'] = 'markdown'
    focus: str = Field(default='', max_length=300)
    persona: dict | None = None


class IdeaAngles(IdeaContext):
    count: int = Field(default=4, ge=3, le=6)
    exclude: list[str] = Field(default_factory=list, max_length=30)
    avoid_structures: list[Literal['problem', 'journey', 'compare', 'myth', 'howto', 'history', 'story']] = Field(default_factory=list, max_length=7)
    custom: str = Field(default='', max_length=200)
    merge: list[dict] | None = Field(default=None, min_length=2, max_length=2)
    scope: Literal['single'] = 'single'  # a series plugs in here later


class IdeaOutline(IdeaContext):
    angle: dict
    previous: dict | None = None
    feedback: str = Field(default='', max_length=300)


class CreateProject(Body):
    title: str = Field(min_length=1, max_length=80)
    source_text: str = Field(min_length=1, max_length=24000)
    manuscript_format: Literal['plain', 'markdown'] = 'plain'
    mode: Literal['script'] = 'script'
    teaching_style: Literal['popular', 'technical'] = 'popular'
    theme_id: str | None = Field(default=None, max_length=40)
    origin: dict | None = None  # how the video was conceived (ideation); checked by services.workflow.ideation
    research: dict | None = None  # the research brief: its facts become the course's evidence pack
    evidence: list[dict] | None = Field(default=None, max_length=40)  # further evidence {text, source?}
    review: bool = False  # require a passed content review even without evidence
    topic_id: str | None = Field(default=None, max_length=40)  # the chosen topic (选题台) the video starts from


class StudioProfile(Body):
    keywords: list[str] = Field(min_length=1, max_length=10)
    daily_auto: bool = False


class TopicRefresh(Body):
    persona: dict | None = None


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


class ReviewRun(Body):
    ai: bool = False  # also let the model judge claims the rules could not trace (paid)


class ReviewOverride(Body):
    item_id: str = Field(min_length=6, max_length=40)
    note: str = Field(min_length=1, max_length=300)


class HotRefresh(Body):
    pass


class BasketAdd(Body):
    item: dict


class IdeasCreate(Body):
    item_ids: list[str] | None = Field(default=None, max_length=8)
    item: dict | None = None
    label: str = Field(default='', max_length=40)
    persona: dict | None = None
    hint: str = Field(default='', max_length=120)


class BasketNote(Body):
    note: str = Field(default='', max_length=60)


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


class ReviewDismiss(Body):
    item_id: str = Field(min_length=6, max_length=40)
    dismissed: bool


class ReviewRequired(Body):
    required: bool


class StudioReview(Body):
    source_text: str = Field(min_length=1, max_length=24000)
    manuscript_format: Literal['plain', 'markdown'] = 'markdown'
    research: dict | None = None
    evidence: list[dict] | None = Field(default=None, max_length=40)
    ai: bool = False


class Revision(Body):
    expected_revision: int = Field(ge=1)


class VoiceScene(Revision):
    scene_id: str


class CostEstimate(Revision):
    operation: Literal['voice']
    scenes: list[VoiceScene] = Field(default_factory=list, max_length=20)


class ProjectVoice(Revision):
    speaker: str = Field(min_length=1, max_length=200)


class ProjectTheme(Revision):
    theme_id: str = Field(min_length=1, max_length=40)
    accent: str | None = Field(default=None, pattern=r'^#[0-9a-fA-F]{6}$')


class DeleteProject(Revision):
    confirmed: bool


def _provider_error_status(code):
    if code in ('output_limit', 'input_limit', 'unsafe_destination'):
        return 422
    if code in ('missing_setting', 'invalid_auth', 'invalid_setting'):
        return 503
    return 502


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
        from services.workflow import usage_log
        usage_log.install(configured)
        try: yield
        finally: usage_log.uninstall()

    app = FastAPI(title='Teaching Projects', lifespan=lifespan, docs_url=None, redoc_url=None,
                  dependencies=[Depends(access)])
    app.state.authentication = authentication
    app.include_router(account_routes)
    app.include_router(visual_routes)
    app.add_middleware(CORSMiddleware, allow_origins=sorted(ORIGINS),
                       allow_methods=['GET', 'POST', 'PATCH'], allow_headers=['Content-Type'])
    app.add_middleware(LocalRequestsMiddleware)
    from services.workflow.usage_log import RequestScope
    app.add_middleware(RequestScope)

    @app.exception_handler(StoreError)
    async def store_error(request, error):
        status = {'not_found': 404, 'conflict': 409, 'not_ready': 409, 'validation': 422,
                  'assets': 422, 'timing_cache': 422, 'database': 503, 'storage': 503, 'invalid_profile': 503,
                  'unauthorized': 401, 'rate_limit': 429, 'content_type': 415, 'review_required': 409}.get(error.code, 400)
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

    @app.get('/api/research/status')
    def research_status_route():
        return hotspot_research.research_status()

    @app.get('/api/research/trends')
    def research_trends_route(platform: str = 'all', limit: int = 12):
        try:
            with httpx.Client(timeout=20, trust_env=False) as client:
                return hotspot_trends.fetch_trends(platform, client=client, limit=limit)
        except ProviderError as exc:
            return JSONResponse({'code': exc.code, 'message': str(exc)},
                                status_code=_provider_error_status(exc.code))

    @app.post('/api/research/search')
    def research_search_route(body: ResearchSearch):
        try:
            with httpx.Client(timeout=30, trust_env=False) as client:
                return hotspot_research.search_hot_sources(
                    body.query, platforms=body.platforms, time_range=body.time_range,
                    max_results=body.max_results, client=client)
        except ProviderError as exc:  # a ValueError too: catch it first
            return JSONResponse({'code': exc.code, 'message': str(exc)},
                                status_code=_provider_error_status(exc.code))
        except ValueError as problem:
            return JSONResponse({'code': 'validation', 'message': str(problem)}, status_code=422)

    @app.post('/api/research/extract')
    def research_extract_route(body: ResearchExtract):
        try:
            with httpx.Client(timeout=30, trust_env=False) as client:
                item = hotspot_research.extract_url_content(body.url, client=client)
                return {'item': item}
        except ProviderError as exc:  # a ValueError too: catch it first
            return JSONResponse({'code': exc.code, 'message': str(exc)},
                                status_code=_provider_error_status(exc.code))
        except ValueError as problem:
            return JSONResponse({'code': 'validation', 'message': str(problem)}, status_code=422)

    @app.post('/api/research/analyze')
    def research_analyze_route(body: ResearchAnalyze, request: Request):
        user_id = getattr(request.state, 'user', {}).get('id')
        try:
            llm = resolve_llm(request.app.state.store, user_id)
            with httpx.Client(timeout=120, trust_env=False) as client:
                brief = hotspot_research.analyze_viral_brief(
                    llm, client, topic=body.topic.strip(), sources=body.sources,
                    viral_style=body.viral_style, user_id=user_id)
            return {'brief': brief}
        except ProviderError as exc:  # a ValueError too: catch it first
            return JSONResponse({'code': exc.code, 'message': str(exc)},
                                status_code=_provider_error_status(exc.code))
        except ValueError as problem:
            return JSONResponse({'code': 'validation', 'message': str(problem)}, status_code=422)

    @app.post('/api/research/pitches')
    def research_pitches_route(body: ResearchPitches, request: Request):
        user_id = getattr(request.state, 'user', {}).get('id')
        try:
            llm = resolve_llm(request.app.state.store, user_id)
            with httpx.Client(timeout=120, trust_env=False) as client:
                pitches = hotspot_research.generate_platform_pitches(
                    llm, client, topic=body.topic.strip(), brief=body.brief, user_id=user_id)
            return {'pitches': pitches}
        except ProviderError as exc:  # a ValueError too: catch it first
            return JSONResponse({'code': exc.code, 'message': str(exc)},
                                status_code=_provider_error_status(exc.code))
        except ValueError as problem:
            return JSONResponse({'code': 'validation', 'message': str(problem)}, status_code=422)

    @app.post('/api/manuscripts/hooks')
    def manuscript_hooks_route(body: ManuscriptHooks, request: Request):
        user_id = getattr(request.state, 'user', {}).get('id')
        try:
            llm = resolve_llm(request.app.state.store, user_id)
            with httpx.Client(timeout=120, trust_env=False) as client:
                hooks = generate_hooks(body.title, body.source_text, llm, client,
                                       research=body.research, persona=body.persona, user_id=user_id)
            return {'hooks': hooks}
        except ProviderError as exc:  # a ValueError too: catch it first
            return JSONResponse({'code': exc.code, 'message': str(exc)},
                                status_code=_provider_error_status(exc.code))
        except ValueError as problem:
            return JSONResponse({'code': 'validation', 'message': str(problem)}, status_code=422)

    @app.post('/api/manuscripts/polish')
    def manuscript_polish_route(body: ManuscriptPolish, request: Request):
        user_id = getattr(request.state, 'user', {}).get('id')
        try:
            llm = resolve_llm(request.app.state.store, user_id)
            with httpx.Client(timeout=120, trust_env=False) as client:
                text = polish_manuscript(body.source_text, llm, client,
                                         manuscript_format=body.manuscript_format, persona=body.persona,
                                         instruction=body.instruction, user_id=user_id)
            return {'text': text}
        except ProviderError as exc:  # a ValueError too: catch it first
            return JSONResponse({'code': exc.code, 'message': str(exc)},
                                status_code=_provider_error_status(exc.code))
        except ValueError as problem:
            return JSONResponse({'code': 'validation', 'message': str(problem)}, status_code=422)

    @app.post('/api/manuscripts/rewrite-section')
    def manuscript_rewrite_section_route(body: ManuscriptRewriteSection, request: Request):
        user_id = getattr(request.state, 'user', {}).get('id')
        try:
            llm = resolve_llm(request.app.state.store, user_id)
            with httpx.Client(timeout=120, trust_env=False) as client:
                text = rewrite_section(body.title, body.source_text, body.section_id, body.instruction, llm, client,
                                       persona=body.persona, research=body.research, user_id=user_id)
            return {'text': text}
        except ProviderError as exc:  # a ValueError too: catch it first
            return JSONResponse({'code': exc.code, 'message': str(exc)},
                                status_code=_provider_error_status(exc.code))
        except ValueError as problem:
            return JSONResponse({'code': 'validation', 'message': str(problem)}, status_code=422)

    @app.post('/api/manuscripts/critique')
    def manuscript_critique_route(body: ManuscriptCritique, request: Request):
        user_id = getattr(request.state, 'user', {}).get('id')
        try:
            llm = resolve_llm(request.app.state.store, user_id)
            with httpx.Client(timeout=120, trust_env=False) as client:
                critique = critique_manuscript(body.title, body.source_text, llm, client,
                                               manuscript_format=body.manuscript_format, user_id=user_id)
            return {'critique': critique}
        except ProviderError as exc:  # a ValueError too: catch it first
            return JSONResponse({'code': exc.code, 'message': str(exc)},
                                status_code=_provider_error_status(exc.code))
        except ValueError as problem:
            return JSONResponse({'code': 'validation', 'message': str(problem)}, status_code=422)

    @app.post('/api/manuscripts/publish-kit')
    def manuscript_publish_kit_route(body: ManuscriptPublishKit, request: Request):
        user_id = getattr(request.state, 'user', {}).get('id')
        try:
            llm = resolve_llm(request.app.state.store, user_id)
            with httpx.Client(timeout=120, trust_env=False) as client:
                kit = generate_publish_kit(body.title, body.source_text, llm, client,
                                           platform=body.platform, user_id=user_id)
            return {'kit': kit}
        except ProviderError as exc:  # a ValueError too: catch it first
            return JSONResponse({'code': exc.code, 'message': str(exc)},
                                status_code=_provider_error_status(exc.code))
        except ValueError as problem:
            return JSONResponse({'code': 'validation', 'message': str(problem)}, status_code=422)

    @app.post('/api/manuscripts/from-article')
    def manuscript_from_article_route(body: ManuscriptFromArticle, request: Request):
        user_id = getattr(request.state, 'user', {}).get('id')
        try:
            llm = resolve_llm(request.app.state.store, user_id)
            with httpx.Client(timeout=120, trust_env=False) as client:
                result = convert_article_to_manuscript(
                    body.article_text, llm, client,
                    title=body.title, duration_hint=body.duration_hint,
                    teaching_style=body.teaching_style, manuscript_format=body.manuscript_format,
                    focus=body.focus, persona=body.persona, user_id=user_id)
            return result
        except ProviderError as exc:  # a ValueError too: catch it first
            return JSONResponse({'code': exc.code, 'message': str(exc)},
                                status_code=_provider_error_status(exc.code))
        except ValueError as problem:
            return JSONResponse({'code': 'validation', 'message': str(problem)}, status_code=422)

    @app.post('/api/manuscripts/generate')
    def manuscript_generate(body: GenerateManuscript, request: Request):
        try:
            llm = resolve_llm(request.app.state.store, getattr(request.state, 'user', {}).get('id'))
            # Direct, never via HTTP(S)_PROXY: the destination check pins the connection to an address it checked.
            with httpx.Client(timeout=120, trust_env=False) as client:
                text = generate_manuscript(body.title, llm, client, audience=body.audience,
                    duration_hint=body.duration_hint, outline=body.outline,
                    user_id=getattr(request.state, 'user', {}).get('id'),
                    teaching_style=body.teaching_style, manuscript_format=body.manuscript_format,
                    plan=body.plan, research=body.research, persona=body.persona, formula=body.formula)
        except ProviderError as exc:
            return JSONResponse({'code': exc.code, 'message': str(exc)},
                                status_code=_provider_error_status(exc.code))
        return {'text': text}

    @app.post('/api/ideas/angles')
    def idea_angles(body: IdeaAngles, request: Request):
        user_id = getattr(request.state, 'user', {}).get('id')
        try:
            merge = [ideation.check_angle(a) for a in body.merge] if body.merge else None
            exclude = [ideation._text(t, 40, 'exclude') for t in body.exclude]
            research = hotspot_research.check_brief(body.research) if body.research is not None else None
        except ValueError as problem:
            return JSONResponse({'code': 'validation', 'message': str(problem)}, status_code=422)
        if body.custom.strip() and merge:
            return JSONResponse({'code': 'validation', 'message': 'custom 与 merge 只能选一个'}, status_code=422)
        try:
            llm = resolve_llm(request.app.state.store, user_id)
            with httpx.Client(timeout=120, trust_env=False) as client:
                angles = ideation.generate_angles(llm, client, topic=body.topic.strip(), notes=body.notes.strip(),
                    audience=body.audience.strip(), duration_hint=body.duration_hint.strip(), teaching_style=body.teaching_style,
                    count=body.count, exclude=exclude, avoid_structures=body.avoid_structures, custom=body.custom.strip(), merge=merge,
                    research=research, persona=body.persona, user_id=user_id)
        except ProviderError as exc:
            return JSONResponse({'code': exc.code, 'message': str(exc)}, status_code=_provider_error_status(exc.code))
        return {'angles': angles}

    @app.post('/api/ideas/outline')
    def idea_outline(body: IdeaOutline, request: Request):
        user_id = getattr(request.state, 'user', {}).get('id')
        try:
            angle = ideation.check_angle(body.angle)
            previous = ideation.check_outline(body.previous) if body.previous is not None else None
            research = hotspot_research.check_brief(body.research) if body.research is not None else None
            if body.formula is not None:
                from services.studio.breakdowns import check_formula
                check_formula(body.formula)
        except ValueError as problem:
            return JSONResponse({'code': 'validation', 'message': str(problem)}, status_code=422)
        if (previous is None) != (not body.feedback.strip()):
            return JSONResponse({'code': 'validation', 'message': '修改意见需要和上一版大纲一起提交'}, status_code=422)
        try:
            llm = resolve_llm(request.app.state.store, user_id)
            with httpx.Client(timeout=120, trust_env=False) as client:
                outline = ideation.generate_outline(llm, client, topic=body.topic.strip(), angle=angle, notes=body.notes.strip(),
                    audience=body.audience.strip(), duration_hint=body.duration_hint.strip(), teaching_style=body.teaching_style,
                    previous=previous, feedback=body.feedback.strip(), research=research, persona=body.persona, user_id=user_id, formula=body.formula)
        except ProviderError as exc:
            return JSONResponse({'code': exc.code, 'message': str(exc)}, status_code=_provider_error_status(exc.code))
        return {'outline': outline}

    def evidence_pack(research, evidence):
        """The research brief's facts, then any further evidence, numbered E1, E2… together."""
        from services.workflow.research import check_brief
        from services.workflow.review import check_evidence, evidence_from_brief
        try:
            items = [{k: v for k, v in e.items() if k != 'id'} for e in evidence_from_brief(check_brief(research))] if research else []
            return check_evidence(items + list(evidence or []))
        except ValueError as problem:
            raise StoreError('validation', str(problem)) from None

    def review_model(request):
        user_id = getattr(request.state, 'user', {}).get('id')
        return resolve_llm(request.app.state.store, user_id), user_id

    @app.get('/api/projects/{project_id}/review')
    def project_review_state(project_id: str, request: Request):
        from services.visual.course_review import state
        return state(request.app.state.store.get_project(project_id))

    @app.post('/api/projects/{project_id}/review')
    def project_review(project_id: str, body: ReviewRun, request: Request):
        llm, user_id = review_model(request) if body.ai else (None, None)
        try:
            with httpx.Client(timeout=120, trust_env=False) as client:
                return request.app.state.reviews.run(project_id, ai=body.ai, llm=llm, client=client, user_id=user_id)
        except ProviderError as exc:
            return JSONResponse({'code': exc.code, 'message': str(exc)}, status_code=_provider_error_status(exc.code))

    @app.post('/api/projects/{project_id}/review/override')
    def project_review_override(project_id: str, body: ReviewOverride, request: Request):
        return request.app.state.reviews.override(project_id, body.item_id, body.note, getattr(request.state, 'user', {}).get('id'))

    @app.post('/api/projects/{project_id}/review/dismiss')
    def project_review_dismiss(project_id: str, body: ReviewDismiss, request: Request):
        return request.app.state.reviews.dismiss(project_id, body.item_id, body.dismissed, getattr(request.state, 'user', {}).get('id'))

    @app.post('/api/projects/{project_id}/review/required')
    def project_review_required(project_id: str, body: ReviewRequired, request: Request):
        return request.app.state.reviews.set_required(project_id, body.required)

    @app.get('/api/tasks')
    def account_tasks(request: Request):
        from services.projects.activity import tasks
        return JSONResponse(tasks(request.app.state.store, getattr(request.state, 'user', {}).get('id')), headers={'Cache-Control': 'no-store'})

    @app.get('/api/usage')
    def account_usage(request: Request):
        from services.projects.activity import usage
        return JSONResponse(usage(request.app.state.store, getattr(request.state, 'user', {}).get('id')), headers={'Cache-Control': 'no-store'})

    @app.get('/api/usage/estimate')
    def account_usage_estimate(request: Request, kinds: str = ''):
        from services.projects.activity import estimate
        chosen = [k for k in kinds.split(',') if re.fullmatch(r'[a-z_]{1,40}', k)][:5]
        if not chosen: raise StoreError('validation', 'kinds must name 1–5 call kinds')
        return estimate(request.app.state.store, getattr(request.state, 'user', {}).get('id'), chosen)

    # 热点墙 · 灵感篮 · 发散 · 已定选题 ------------------------------------------------------------------------------
    def owner(request):
        return getattr(request.state, 'user', {}).get('id')

    @app.get('/api/studio/hot/meta')
    def studio_hot_meta(request: Request):
        return JSONResponse(request.app.state.hotwall.meta(owner(request), request.app.state.topics.profile(owner(request))['keywords']),
                            headers={'Cache-Control': 'no-store'})

    @app.get('/api/studio/hot')
    def studio_hot(request: Request, source: str, category: str = 'ai', window: str = 'week', q: str = '', force: bool = False, load: bool = False):
        if len(q) > 60: raise StoreError('validation', 'q: at most 60 characters')
        keywords = request.app.state.topics.profile(owner(request))['keywords'] if category == 'mine' else ()
        return JSONResponse(request.app.state.hotwall.column(owner(request), source, category, window, query=q.strip(), keywords=keywords, force=force, load=load),
                            headers={'Cache-Control': 'no-store'})

    @app.post('/api/studio/hot/refresh')
    def studio_hot_refresh(body: HotRefresh, request: Request):
        return request.app.state.hotwall.refresh(owner(request))

    @app.get('/api/studio/basket')
    def studio_basket(request: Request):
        return request.app.state.studio.basket(owner(request))

    @app.post('/api/studio/basket')
    def studio_basket_add(body: BasketAdd, request: Request):
        return request.app.state.studio.add(owner(request), body.item)

    @app.post('/api/studio/basket/{item_id}/remove')
    def studio_basket_remove(item_id: str, request: Request):
        if not re.fullmatch(r'[0-9a-f]{16}|\*', item_id): raise StoreError('not_found', 'not in the basket')
        return request.app.state.studio.remove(owner(request), item_id)

    @app.post('/api/studio/ideas', status_code=202)
    def studio_ideas(body: IdeasCreate, request: Request):
        """Queue a divergence (paid; the runner makes the cards) and return the job to follow."""
        from services.studio.chosen import IdeaJobs
        return IdeaJobs(request.app.state.store).enqueue(owner(request), item_ids=body.item_ids, item=body.item, label=body.label,
                                                        persona=body.persona, hint=body.hint)

    @app.get('/api/studio/ideas/latest')
    def studio_ideas_latest(request: Request):
        from services.studio.chosen import IdeaJobs
        return JSONResponse({'job': IdeaJobs(request.app.state.store).latest(owner(request))}, headers={'Cache-Control': 'no-store'})

    @app.get('/api/studio/ideas/{idea_id}')
    def studio_ideas_job(idea_id: str, request: Request):  # not job_id: that name is checked as a course job by access()
        from services.projects.store import identifier
        from services.studio.chosen import IdeaJobs
        return JSONResponse(IdeaJobs(request.app.state.store).get(owner(request), identifier(idea_id)), headers={'Cache-Control': 'no-store'})

    @app.post('/api/studio/basket/{item_id}/note')
    def studio_basket_note(item_id: str, body: BasketNote, request: Request):
        if not re.fullmatch(r'[0-9a-f]{16}', item_id): raise StoreError('not_found', 'not in the basket')
        return request.app.state.studio.note(owner(request), item_id, body.note)

    @app.get('/api/studio/feeds')
    def studio_feeds(request: Request):
        return request.app.state.studio.feeds(owner(request))

    @app.get('/api/studio/feeds/{feed_id}')
    def studio_feed(feed_id: str, request: Request):
        from services.projects.store import identifier
        return request.app.state.studio.feed(owner(request), identifier(feed_id))

    @app.get('/api/studio/starred')
    def studio_starred(request: Request):
        return request.app.state.studio.starred(owner(request))

    @app.post('/api/studio/chosen/{topic_id}/archive')
    def studio_chosen_archive(topic_id: str, body: TopicArchive, request: Request):
        from services.projects.store import identifier
        return request.app.state.studio.archive(owner(request), identifier(topic_id), body.archived)

    @app.post('/api/studio/chosen/{topic_id}/delete')
    def studio_chosen_delete(topic_id: str, request: Request):
        from services.projects.store import identifier
        return request.app.state.studio.delete(owner(request), identifier(topic_id))

    @app.get('/api/studio/formula/carry')
    def studio_formula_carried(request: Request):
        return request.app.state.studio.carried(owner(request))

    @app.post('/api/studio/formula/carry')
    def studio_formula_carry(body: FormulaCarry, request: Request):
        return request.app.state.studio.carry(owner(request), body.formula)

    @app.get('/api/studio/hot/preview')
    def studio_hot_preview(request: Request, url: str):
        from services.studio.hotwall import preview
        return preview(request.app.state.store, url[:300])

    @app.post('/api/studio/chosen', status_code=201)
    def studio_choose(body: ChooseTopic, request: Request):
        from services.projects.store import identifier
        studio = request.app.state.studio
        if body.origin == 'card':
            if body.feed_id is None or body.index is None: raise StoreError('validation', 'feed_id and index are required')
            return studio.choose_card(owner(request), identifier(body.feed_id), body.index, body.formula)
        if body.origin == 'manual': return studio.choose_manual(owner(request), body.title, body.notes, body.item_ids, body.formula)
        return studio.choose_article(owner(request), body.title, body.text)

    @app.get('/api/studio/chosen')
    def studio_chosen(request: Request, q: str = '', archived: bool = False):
        return request.app.state.studio.chosen(owner(request), q=q, archived=archived)

    @app.get('/api/studio/chosen/{topic_id}')
    def studio_chosen_one(topic_id: str, request: Request, article: bool = False):
        from services.projects.store import identifier
        return request.app.state.studio.get(owner(request), identifier(topic_id), with_article=article)

    @app.get('/api/studio/profile')
    def studio_profile(request: Request):
        return request.app.state.topics.profile(getattr(request.state, 'user', {}).get('id'))

    @app.post('/api/studio/profile')
    def studio_profile_save(body: StudioProfile, request: Request):
        return request.app.state.topics.save_profile(getattr(request.state, 'user', {}).get('id'), body.keywords, body.daily_auto)

    @app.get('/api/studio/topics')
    def studio_topics(request: Request, day: str | None = None):
        from datetime import date
        try: chosen = date.fromisoformat(day) if day else None
        except ValueError: raise StoreError('validation', 'day must be YYYY-MM-DD') from None
        return request.app.state.topics.feed(getattr(request.state, 'user', {}).get('id'), chosen)

    @app.post('/api/studio/topics/refresh')
    def studio_topics_refresh(body: TopicRefresh, request: Request):
        llm, user_id = review_model(request)
        try:
            with httpx.Client(timeout=120, trust_env=False) as client:
                return request.app.state.topics.refresh(user_id, llm, client, persona=body.persona)
        except ProviderError as exc:
            return JSONResponse({'code': exc.code, 'message': str(exc)}, status_code=_provider_error_status(exc.code))

    @app.post('/api/studio/topics/{feed_id}/star')
    def studio_topics_star(feed_id: str, body: TopicStar, request: Request):
        from services.projects.store import identifier
        return request.app.state.topics.star(getattr(request.state, 'user', {}).get('id'), identifier(feed_id), body.index, body.starred)

    @app.post('/api/studio/breakdowns/upload', status_code=201)
    async def studio_breakdown_upload(request: Request):
        """A video as the raw request body (Content-Type video/*, X-Filename URL-encoded), streamed to disk."""
        import asyncio, uuid as uuidlib
        from urllib.parse import unquote
        from starlette.concurrency import run_in_threadpool
        from services.studio import breakdowns as bd
        kind = request.headers.get('content-type', '').split(';')[0]
        filename = unquote(request.headers.get('x-filename', ''))[:160] or '上传的视频'
        ext = bd.VIDEO_TYPES.get(kind) or next((e for e in bd.VIDEO_TYPES.values() if filename.lower().endswith(e)), None)
        if not ext: raise StoreError('content_type', '只支持 mp4、mov、webm、mkv 视频')
        target = bd.WORK / 'uploads'; target.mkdir(parents=True, exist_ok=True)
        path = target / f'{uuidlib.uuid4()}{ext}'
        size, deadline = 0, asyncio.get_running_loop().time() + 600
        from starlette.requests import ClientDisconnect
        try:
            with path.open('xb') as out:
                async for chunk in request.stream():
                    size += len(chunk)
                    if size > bd.MAX_UPLOAD: raise StoreError('validation', '视频不能超过 200MB')
                    if asyncio.get_running_loop().time() > deadline: raise StoreError('validation', '上传超时')
                    out.write(chunk)
            if size == 0: raise StoreError('validation', '没有收到视频内容')
            return await run_in_threadpool(request.app.state.breakdowns.from_upload, getattr(request.state, 'user', {}).get('id'), path, filename)
        except ClientDisconnect:  # the upload was cut off: nothing to keep, nobody to answer
            path.unlink(missing_ok=True)
            return JSONResponse({'code': 'validation', 'message': '上传中断'}, status_code=400)
        except BaseException:
            path.unlink(missing_ok=True)
            raise

    @app.post('/api/studio/breakdowns', status_code=201)
    def studio_breakdown_create(body: BreakdownCreate, request: Request):
        owner = getattr(request.state, 'user', {}).get('id')
        if body.kind == 'text': return request.app.state.breakdowns.from_text(owner, body.title, body.text)
        with httpx.Client(timeout=60, trust_env=False) as client:
            return request.app.state.breakdowns.from_link(owner, body.url.strip(), client)

    @app.get('/api/studio/breakdowns')
    def studio_breakdowns(request: Request):
        return request.app.state.breakdowns.list(getattr(request.state, 'user', {}).get('id'))

    @app.get('/api/studio/breakdowns/{breakdown_id}')
    def studio_breakdown(breakdown_id: str, request: Request):
        from services.projects.store import identifier
        return request.app.state.breakdowns.get(getattr(request.state, 'user', {}).get('id'), identifier(breakdown_id))

    @app.post('/api/studio/breakdowns/{breakdown_id}/retry')
    def studio_breakdown_retry(breakdown_id: str, request: Request):
        from services.projects.store import identifier
        return request.app.state.breakdowns.retry(getattr(request.state, 'user', {}).get('id'), identifier(breakdown_id))

    @app.post('/api/studio/breakdowns/{breakdown_id}/delete')
    def studio_breakdown_delete(breakdown_id: str, request: Request):
        from services.projects.store import identifier
        return request.app.state.breakdowns.delete(getattr(request.state, 'user', {}).get('id'), identifier(breakdown_id))

    @app.get('/api/studio/breakdowns/{breakdown_id}/frames/{name}')
    def studio_breakdown_frame(breakdown_id: str, name: str, request: Request):
        from services.projects.store import identifier
        if not re.fullmatch(r'frame-[0-9.]+\.jpg', name): raise StoreError('not_found', '没有这张关键帧')
        path = request.app.state.breakdowns.frame_file(getattr(request.state, 'user', {}).get('id'), identifier(breakdown_id), name)
        return FileResponse(path, media_type='image/jpeg', headers={'X-Content-Type-Options': 'nosniff'})

    @app.post('/api/studio/formulas', status_code=201)
    def studio_formula(body: FormulaCreate, request: Request):
        from services.projects.store import identifier
        llm, user_id = review_model(request)
        try:
            with httpx.Client(timeout=120, trust_env=False) as client:
                return request.app.state.breakdowns.formula(user_id, [identifier(i) for i in body.breakdown_ids], llm, client)
        except ProviderError as exc:
            return JSONResponse({'code': exc.code, 'message': str(exc)}, status_code=_provider_error_status(exc.code))

    @app.post('/api/studio/formulas/{formula_id}/delete')
    def studio_formula_delete(formula_id: str, request: Request):
        from services.projects.store import identifier
        return request.app.state.breakdowns.delete_formula(getattr(request.state, 'user', {}).get('id'), identifier(formula_id))

    @app.post('/api/studio/formulas/{formula_id}/confirm')
    def studio_formula_confirm(formula_id: str, body: FormulaConfirm, request: Request):
        from services.projects.store import identifier
        return request.app.state.breakdowns.confirm_formula(getattr(request.state, 'user', {}).get('id'), identifier(formula_id), body.formula)

    @app.post('/api/studio/review')
    def studio_review(body: StudioReview, request: Request):
        from services.workflow import review as rv
        evidence = evidence_pack(body.research, body.evidence)
        llm, user_id = review_model(request) if body.ai else (None, None)
        try:
            with httpx.Client(timeout=120, trust_env=False) as client:
                return {'evidence': evidence, **rv.review(body.source_text, body.manuscript_format, evidence, llm=llm, client=client, ai=body.ai, user_id=user_id)}
        except ProviderError as exc:  # a ValueError too: catch it first
            return JSONResponse({'code': exc.code, 'message': str(exc)}, status_code=_provider_error_status(exc.code))
        except ValueError as problem:
            return JSONResponse({'code': 'validation', 'message': str(problem)}, status_code=422)

    @app.post('/api/projects', status_code=201)
    def create(body: CreateProject, request: Request):
        evidence = evidence_pack(body.research, body.evidence)
        project = request.app.state.store.create_project(body.title, body.source_text,
            getattr(request.state, 'user', {}).get('id'), teaching_style=body.teaching_style, theme_id=body.theme_id, origin=body.origin,
            evidence=evidence, review_required=body.review, topic_id=body.topic_id,
            **({'manuscript_format': 'markdown'} if body.manuscript_format == 'markdown' else {}))
        # Chapters right away (free, local): the workbench opens ready to voice.
        return request.app.state.visual.prepare(project['id'], project['revision'])

    @app.get('/api/projects/{project_id}')
    def get_project(project_id: str, request: Request):
        return request.app.state.store.get_project(project_id)

    @app.get('/api/projects')
    def projects(request: Request):
        return request.app.state.store.list_projects(getattr(request.state,'user',{}).get('id'))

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
                                 headers={'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no'})

    @app.get('/api/projects/{project_id}/jobs')
    def project_jobs(project_id: str, request: Request):
        request.app.state.jobs.recover()
        return [public_job(row) for row in request.app.state.jobs.list_project(project_id)]

    @app.patch('/api/projects/{project_id}/voice')
    def project_voice(project_id: str, body: ProjectVoice, request: Request):
        return request.app.state.store.set_voice(project_id, body.expected_revision, body.speaker)

    @app.patch('/api/projects/{project_id}/theme')
    def project_theme(project_id: str, body: ProjectTheme, request: Request):
        return request.app.state.store.set_theme(project_id, body.expected_revision, body.theme_id, body.accent)

    @app.get('/api/themes')
    def theme_list():
        from services import themes
        return themes.summaries()

    @app.post('/api/projects/{project_id}/delete')
    def delete_project(project_id: str, body: DeleteProject, request: Request):
        request.app.state.store.delete_project(project_id, body.expected_revision, body.confirmed)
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
