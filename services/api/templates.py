"""模版: built-in and the creator's own video templates, their preview stills, and saving a formula as a template."""
from fastapi import APIRouter, Request
from fastapi.responses import FileResponse, JSONResponse
from pydantic import Field

from services.api.common import Body, owner
from services.studio.templates import Templates, preview_file

router = APIRouter()


class TemplateSave(Body):
    formula: dict
    name: str | None = Field(default=None, max_length=20)
    summary: str | None = Field(default=None, max_length=60)
    theme: str | None = Field(default=None, max_length=40)
    categories: list[str] = Field(default_factory=list, max_length=5)


@router.get('/api/templates')
def templates(request: Request):
    return JSONResponse(Templates(request.app.state.store).list(owner(request)), headers={'Cache-Control': 'no-store'})


@router.get('/api/templates/{template_id}')
def template(template_id: str, request: Request):
    return Templates(request.app.state.store).get(owner(request), template_id)


@router.get('/api/themes/{theme_id}/preview')
def theme_preview(theme_id: str):
    from services import themes
    return FileResponse(themes.preview_file(theme_id), media_type='image/jpeg', headers={'Cache-Control': 'public, max-age=3600'})


@router.get('/api/motion')
def motion_parts():
    from services import themes
    return {'parts': themes.motion_parts()}


@router.get('/api/motion/{name}.mp4')
def motion_preview(name: str):
    from services import themes
    return FileResponse(themes.motion_file(name), media_type='video/mp4', headers={'Cache-Control': 'public, max-age=3600'})


@router.get('/api/templates/{template_id}/preview/{name}')
def template_preview(template_id: str, name: str):
    return FileResponse(preview_file(template_id, name), media_type='image/jpeg', headers={'Cache-Control': 'public, max-age=3600'})


@router.post('/api/templates', status_code=201)
def save_template(body: TemplateSave, request: Request):
    spec = {'formula': body.formula, 'categories': body.categories,
            **{k: v for k, v in (('name', body.name), ('summary', body.summary), ('theme', body.theme)) if v}}
    return Templates(request.app.state.store).save(owner(request), spec)


@router.post('/api/templates/{template_id}/delete')
def delete_template(template_id: str, request: Request):
    return Templates(request.app.state.store).delete(owner(request), template_id)
