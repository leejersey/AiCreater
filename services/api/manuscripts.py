"""文稿: ideas (讲法 and outlines), manuscript generation and its tools, and article extraction for 「从文章开始」.
Every route here is one or a few paid model calls; provider errors and invalid input are answered by app.py."""
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import Field

from services.api.common import Body, InvalidInput, checked, model, outbound
from services.workflow import ideation
from services.workflow import manuscript as ms
from services.workflow import research

router = APIRouter()


class GenerateManuscript(Body):
    title: str = Field(min_length=1, max_length=80)
    audience: str = Field(default='', max_length=80)
    duration_hint: str = Field(default='', max_length=40)
    outline: str = Field(default='', max_length=1000)
    manuscript_format: Literal['plain', 'markdown'] = 'plain'
    teaching_style: Literal['popular', 'technical'] = 'popular'
    plan: dict | None = None  # {angle, outline} from ideation; checked by services.workflow.ideation
    research: dict | None = None  # a research brief (the chosen topic's evidence)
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


class ResearchExtract(Body):
    url: str = Field(min_length=8, max_length=500)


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


@router.post('/api/research/extract')
def research_extract(body: ResearchExtract, request: Request):
    """An article's text from its link (「从文章开始」); a page read through Tavily is counted as a search call."""
    from services.api.common import owner
    with checked(), outbound(30) as client:
        item = research.extract_url_content(body.url, client=client)
    if item.get('provider') == 'tavily_extract':
        with request.app.state.store.connection() as conn:
            conn.execute("INSERT INTO search_calls(owner_id, provider, purpose) VALUES (%s,'tavily','extract')", [owner(request)])
    return {'item': item}


@router.post('/api/manuscripts/hooks')
def manuscript_hooks(body: ManuscriptHooks, request: Request):
    llm, user_id = model(request)
    with checked(), outbound() as client:
        return {'hooks': ms.generate_hooks(body.title, body.source_text, llm, client, research=body.research, persona=body.persona, user_id=user_id)}


@router.post('/api/manuscripts/polish')
def manuscript_polish(body: ManuscriptPolish, request: Request):
    llm, user_id = model(request)
    with checked(), outbound() as client:
        return {'text': ms.polish_manuscript(body.source_text, llm, client, manuscript_format=body.manuscript_format, persona=body.persona,
                                             instruction=body.instruction, user_id=user_id)}


@router.post('/api/manuscripts/rewrite-section')
def manuscript_rewrite_section(body: ManuscriptRewriteSection, request: Request):
    llm, user_id = model(request)
    with checked(), outbound() as client:
        return {'text': ms.rewrite_section(body.title, body.source_text, body.section_id, body.instruction, llm, client,
                                           persona=body.persona, research=body.research, user_id=user_id)}


@router.post('/api/manuscripts/critique')
def manuscript_critique(body: ManuscriptCritique, request: Request):
    llm, user_id = model(request)
    with checked(), outbound() as client:
        return {'critique': ms.critique_manuscript(body.title, body.source_text, llm, client, manuscript_format=body.manuscript_format, user_id=user_id)}


@router.post('/api/manuscripts/publish-kit')
def manuscript_publish_kit(body: ManuscriptPublishKit, request: Request):
    llm, user_id = model(request)
    with checked(), outbound() as client:
        return {'kit': ms.generate_publish_kit(body.title, body.source_text, llm, client, platform=body.platform, user_id=user_id)}


@router.post('/api/manuscripts/from-article')
def manuscript_from_article(body: ManuscriptFromArticle, request: Request):
    llm, user_id = model(request)
    with checked(), outbound() as client:
        return ms.convert_article_to_manuscript(body.article_text, llm, client, title=body.title, duration_hint=body.duration_hint,
                                                teaching_style=body.teaching_style, manuscript_format=body.manuscript_format,
                                                focus=body.focus, persona=body.persona, user_id=user_id)


@router.post('/api/manuscripts/generate')
def manuscript_generate(body: GenerateManuscript, request: Request):
    llm, user_id = model(request)
    with outbound() as client:   # a ProviderError (input_limit for a bad plan, …) is answered by app.py
        return {'text': ms.generate_manuscript(body.title, llm, client, audience=body.audience, duration_hint=body.duration_hint,
                                               outline=body.outline, user_id=user_id, teaching_style=body.teaching_style,
                                               manuscript_format=body.manuscript_format, plan=body.plan, research=body.research,
                                               persona=body.persona, formula=body.formula)}


@router.post('/api/ideas/angles')
def idea_angles(body: IdeaAngles, request: Request):
    with checked():
        merge = [ideation.check_angle(a) for a in body.merge] if body.merge else None
        exclude = [ideation._text(t, 40, 'exclude') for t in body.exclude]
        brief = research.check_brief(body.research) if body.research is not None else None
    if body.custom.strip() and merge: raise InvalidInput('custom 与 merge 只能选一个')
    llm, user_id = model(request)
    with outbound() as client:
        return {'angles': ideation.generate_angles(llm, client, topic=body.topic.strip(), notes=body.notes.strip(), audience=body.audience.strip(),
                                                   duration_hint=body.duration_hint.strip(), teaching_style=body.teaching_style, count=body.count,
                                                   exclude=exclude, avoid_structures=body.avoid_structures, custom=body.custom.strip(), merge=merge,
                                                   research=brief, persona=body.persona, user_id=user_id)}


@router.post('/api/ideas/outline')
def idea_outline(body: IdeaOutline, request: Request):
    with checked():
        angle = ideation.check_angle(body.angle)
        previous = ideation.check_outline(body.previous) if body.previous is not None else None
        brief = research.check_brief(body.research) if body.research is not None else None
        if body.formula is not None:
            from services.studio.breakdowns import check_formula
            check_formula(body.formula)
    if (previous is None) != (not body.feedback.strip()): raise InvalidInput('修改意见需要和上一版大纲一起提交')
    llm, user_id = model(request)
    with outbound() as client:
        return {'outline': ideation.generate_outline(llm, client, topic=body.topic.strip(), angle=angle, notes=body.notes.strip(),
                                                     audience=body.audience.strip(), duration_hint=body.duration_hint.strip(),
                                                     teaching_style=body.teaching_style, previous=previous, feedback=body.feedback.strip(),
                                                     research=brief, persona=body.persona, user_id=user_id, formula=body.formula)}
