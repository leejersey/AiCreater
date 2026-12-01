"""What the API's route modules share: the strict request body, who is asking, the model client for a request, and the
conversions every route used to write by hand (provider errors and invalid input become JSON answers in app.py)."""
from contextlib import contextmanager

import httpx
from pydantic import BaseModel, ConfigDict

from services.projects.store import StoreError
from services.workflow.providers import ProviderError


class Body(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)


class InvalidInput(ValueError):
    """Input a model call or a check refused: answered as 422 {code: validation, message}."""


def provider_error_status(code):
    if code in ('output_limit', 'input_limit', 'unsafe_destination'):
        return 422
    if code in ('missing_setting', 'invalid_auth', 'invalid_setting'):
        return 503
    return 502


def owner(request):
    """The signed-in account's id (None when authentication is off, as in some tests)."""
    return getattr(request.state, 'user', {}).get('id')


def model(request):
    """(the model this account's calls use, its id)."""
    from services.accounts.model_settings import resolve_llm
    user_id = owner(request)
    return resolve_llm(request.app.state.store, user_id), user_id


@contextmanager
def checked():
    """Inside: a ValueError is invalid input (422); a ProviderError stays itself (the app maps it to its status)."""
    try:
        yield
    except (ProviderError, StoreError):
        raise
    except ValueError as problem:
        raise InvalidInput(str(problem)) from None


@contextmanager
def outbound(timeout=120):
    """An HTTP client for provider calls: direct, never via HTTP(S)_PROXY (destinations are pinned to checked addresses)."""
    with httpx.Client(timeout=timeout, trust_env=False) as client:
        yield client


def evidence_pack(research, evidence):
    """The research brief's facts, then any further evidence, numbered E1, E2… together."""
    from services.workflow.research import check_brief
    from services.workflow.review import check_evidence, evidence_from_brief
    try:
        items = [{k: v for k, v in e.items() if k != 'id'} for e in evidence_from_brief(check_brief(research))] if research else []
        return check_evidence(items + list(evidence or []))
    except ValueError as problem:
        raise StoreError('validation', str(problem)) from None
