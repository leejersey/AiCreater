"""内容审核: a course's review (run, confirm a blocking item, set a reminder aside, require it) and the free pre-review
of a manuscript before the course exists."""
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import Field

from services.projects.store import StoreError
from services.api.common import Body, checked, evidence_pack, model, outbound, owner

router = APIRouter()


class ReviewRun(Body):
    ai: bool = False  # also let the model judge claims the rules could not trace (paid)


class ReviewOverride(Body):
    item_id: str = Field(min_length=6, max_length=40)
    note: str = Field(min_length=1, max_length=300)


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


@router.get('/api/projects/{project_id}/review')
def project_review_state(project_id: str, request: Request):
    from services.visual.course_review import state
    return state(request.app.state.store.get_project(project_id))


@router.post('/api/projects/{project_id}/review')
def project_review(project_id: str, body: ReviewRun, request: Request):
    if body.ai and getattr(request.state, 'token', None):
        raise StoreError('forbidden', 'AI 判断会调用模型（计费），不能由 Agent 直接发起')
    llm, user_id = model(request) if body.ai else (None, None)
    with outbound() as client:
        return request.app.state.reviews.run(project_id, ai=body.ai, llm=llm, client=client, user_id=user_id)


@router.post('/api/projects/{project_id}/review/override')
def project_review_override(project_id: str, body: ReviewOverride, request: Request):
    return request.app.state.reviews.override(project_id, body.item_id, body.note, owner(request))


@router.post('/api/projects/{project_id}/review/dismiss')
def project_review_dismiss(project_id: str, body: ReviewDismiss, request: Request):
    return request.app.state.reviews.dismiss(project_id, body.item_id, body.dismissed, owner(request))


@router.post('/api/projects/{project_id}/review/required')
def project_review_required(project_id: str, body: ReviewRequired, request: Request):
    return request.app.state.reviews.set_required(project_id, body.required)


@router.post('/api/studio/review')
def studio_review(body: StudioReview, request: Request):
    from services.workflow import review as rv
    evidence = evidence_pack(body.research, body.evidence)
    llm, user_id = model(request) if body.ai else (None, None)
    with checked(), outbound() as client:
        return {'evidence': evidence, **rv.review(body.source_text, body.manuscript_format, evidence, llm=llm, client=client, ai=body.ai, user_id=user_id)}
