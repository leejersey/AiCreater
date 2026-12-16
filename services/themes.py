"""The built-in scene themes, read from packages/scene-themes/themes. The renderer (TypeScript) owns their validation;
here a course picks one by id and every Agent and export job freezes the theme it was started with."""
import copy
import json
import re
from functools import lru_cache
from pathlib import Path

THEMES_DIR = Path(__file__).resolve().parents[1] / 'packages/scene-themes/themes'
FONTS_FILE = THEMES_DIR.parent / 'fonts.json'
DEFAULT_THEME = 'blueprint'
# What a v1 theme (and anything a v2 theme leaves out) looks like; mirrors V1_DEFAULTS in packages/scene-themes.
V1_LOOK = {'surface': {'kind': 'flat'}, 'type': {'displayWeight': 700, 'titleScale': 1, 'tracking': 0},
           'motion': {'pace': 'normal', 'easing': 'smooth', 'entrance': 'rise', 'emphasis': 'glow', 'transition': 'crossfade'}}
_DECORATION_BACKGROUND = {'none': 'solid', 'grid': 'grid', 'grain': 'grain', 'scanlines': 'scanlines'}


@lru_cache(maxsize=1)
def fonts():
    """The bundled fonts (packages/scene-themes/fonts.json, shared with the renderer)."""
    return json.loads(FONTS_FILE.read_text(encoding='utf-8'))['fonts']


def look(theme):
    """background / surface / type / motion of a theme: v2 carries them, v1 gets its decoration and the v1 defaults."""
    if theme.get('schemaVersion') == 'scene-theme:2':
        return {k: copy.deepcopy(theme[k]) for k in ('background', 'surface', 'type', 'motion')}
    return {'background': {'kind': _DECORATION_BACKGROUND.get(theme.get('decoration'), 'solid'), 'colors': [], 'intensity': 1, 'drift': False},
            **copy.deepcopy(V1_LOOK)}


def scene_props(theme):
    """What a scene receives as `theme` (mirrors sceneThemeProps in packages/scene-themes)."""
    stacks = {name: f['stack'] for name, f in fonts().items()}
    the = look(theme)
    return {**theme['colors'],
            'fontDisplay': stacks.get(theme['fonts']['display'], stacks['Noto Sans SC']),
            'fontBody': stacks.get(theme['fonts']['body'], stacks['Noto Sans SC']),
            'fontMono': stacks.get(theme['fonts']['mono'], stacks['JetBrains Mono']),
            'radius': theme['shape']['radius'], 'ruleWidth': theme['shape']['ruleWidth'], 'ruleDash': theme['shape']['ruleDash'],
            'dark': theme['dark'], 'surfaceKind': the['surface']['kind'], 'displayWeight': the['type']['displayWeight'],
            'titleScale': the['type']['titleScale'], 'tracking': the['type']['tracking'], 'motionPace': the['motion']['pace'],
            'motionEasing': the['motion']['easing'], 'motionEntrance': the['motion']['entrance'], 'motionEmphasis': the['motion']['emphasis']}


@lru_cache(maxsize=1)
def _themes():
    themes = {}
    for file in sorted(THEMES_DIR.glob('*.json')):
        theme = json.loads(file.read_text(encoding='utf-8'))
        if theme.get('id') != file.stem: raise RuntimeError(f'theme file {file.name} does not match its id')
        themes[theme['id']] = theme
    if DEFAULT_THEME not in themes: raise RuntimeError('the default theme is missing')
    return themes


def _lookup(theme_id):
    """A built-in theme, or one from the shared library (and recreation drafts), or None."""
    if not isinstance(theme_id, str): return None
    if theme_id in _themes(): return _themes()[theme_id]
    from services.studio import library  # the store imports this module
    return library.theme(theme_id)


def require(theme_id):
    if _lookup(theme_id) is None:
        from services.projects.store import StoreError  # the store imports this module
        raise StoreError('validation', 'Unknown theme; expected one of ' + ', '.join(_themes()) + ' or a library theme')
    return theme_id


def effective(config):
    """A project's theme: the one it chose, or the default for courses made before themes (or whose library theme is gone)."""
    value = (config or {}).get('theme_id')
    return value if _lookup(value) is not None else DEFAULT_THEME


def _luminance(hex_color):
    def channel(c):
        c /= 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = (int(hex_color[i:i + 2], 16) for i in (1, 3, 5))
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)


def contrast(a, b):
    x, y = sorted([_luminance(a), _luminance(b)], reverse=True)
    return (x + 0.05) / (y + 0.05)


def check_accent(theme_id, accent):
    """A course's own accent color (e.g. a brand color) on a built-in theme: #rrggbb, readable on its background."""
    if accent is None: return None
    from services.projects.store import StoreError
    if not isinstance(accent, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', accent):
        raise StoreError('validation', '强调色需为 #rrggbb 格式')
    accent = accent.lower()
    background = _lookup(require(theme_id))['colors']['background']
    if contrast(accent, background) < 3:
        raise StoreError('validation', f'强调色在这个主题的背景上对比度不足（{contrast(accent, background):.1f}:1，至少 3:1），换一个更深或更亮的颜色')
    return accent


def snapshot(theme_id, accent=None):
    """The theme a job freezes; with a course accent, its accent and translucent accent replaced."""
    theme = copy.deepcopy(_lookup(require(theme_id)))
    if accent:
        alpha = theme['colors']['accentSoft'][7:]
        theme['colors'].update(accent=accent, accentSoft=accent + alpha)
    return theme


def accent_of(config):
    """The course's own accent, or None for the theme's."""
    value = (config or {}).get('theme_accent')
    return value if isinstance(value, str) and re.fullmatch(r'#[0-9a-f]{6}', value) else None


def course_snapshot(project):
    return snapshot(project['theme_id'], project.get('theme_accent'))


PREVIEWS = THEMES_DIR.parent / 'previews'
MOTION_FILE = THEMES_DIR.parents[1] / 'scene-kit' / 'motion.json'
MOTION_PREVIEWS = THEMES_DIR.parents[1] / 'scene-kit' / 'previews'


def preview_file(theme_id):
    """The rendered sample frame of a built-in theme (scripts/style-gallery.ts)."""
    from services.projects.store import StoreError
    path = PREVIEWS / f'{require(theme_id)}.jpg'
    if not path.is_file(): raise StoreError('not_found', '这个主题还没有示例图')
    return path


@lru_cache(maxsize=1)
def motion_parts():
    """The kit's motion parts shown on /templates, each with its loop when it has been rendered."""
    parts = json.loads(MOTION_FILE.read_text(encoding='utf-8'))['parts']
    return [{**p, 'video': (MOTION_PREVIEWS / f"{p['name']}.mp4").is_file()} for p in parts]


def motion_file(name):
    from services.projects.store import StoreError
    if not any(p['name'] == name for p in motion_parts()): raise StoreError('not_found', '没有这个动效')
    path = MOTION_PREVIEWS / f'{name}.mp4'
    if not path.is_file(): raise StoreError('not_found', '这个动效还没有示例')
    return path


def summary(t, library=False):
    """What the picker shows of a theme: names, fit, four preview colors, fonts and look; not the full token set."""
    return {'id': t['id'], 'name': t['name'], 'name_zh': t['nameZh'], 'description_zh': t['descriptionZh'],
            'mood': t['mood'], 'best_for': t['bestFor'], 'dark': t['dark'], 'default': t['id'] == DEFAULT_THEME,
            'preview': {k: t['colors'][k] for k in ('background', 'surface', 'foreground', 'accent')},
            'fonts': {role: fonts().get(name, {}).get('zh', name) for role, name in t['fonts'].items() if role != 'mono'},
            'look': {k: v for k, v in look(t).items()}, 'image': not library and (PREVIEWS / f"{t['id']}.jpg").is_file(),
            **({'library': True, 'creator': t.get('_creator'), 'owner': t.get('_owner')} if library else {})}


def summaries():
    """The built-in themes, then the shared library's (recreated) themes."""
    from services.studio import library
    return [summary(t) for t in _themes().values()] + [summary(t, library=True) for t in library.themes()]
