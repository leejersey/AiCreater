"""Article extraction (「从文章开始」) and multi-platform publish kit generation."""
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import Field

from services.api.common import Body, checked, model, outbound
from services.workflow import manuscript as ms
from services.workflow import research

router = APIRouter()


class ResearchExtract(Body):
    url: str = Field(min_length=8, max_length=500)


class ManuscriptPublishKit(Body):
    title: str = Field(default='', max_length=80)
    source_text: str = Field(min_length=1, max_length=24000)
    platform: Literal['general', 'douyin', 'xiaohongshu', 'bilibili', 'wechat'] = 'general'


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


@router.post('/api/manuscripts/publish-kit')
def manuscript_publish_kit(body: ManuscriptPublishKit, request: Request):
    llm, user_id = model(request)
    with checked(), outbound() as client:
        return {'kit': ms.generate_publish_kit(body.title, body.source_text, llm, client, platform=body.platform, user_id=user_id)}
