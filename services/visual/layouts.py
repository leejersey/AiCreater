"""Layouts (packages/scene-layouts): the fields of each layout, and the checks for content a model filled or a person
edited. Mirrors packages/scene-layouts/src/index.ts checkContent; the worker renders, this side refuses bad input before
a job is queued. Also the shape check for editing the words of an Agent scene (its own `const content = {…}`)."""
import json
import re
from functools import lru_cache

from services.projects.store import ROOT, StoreError

LAYOUT_DIR = ROOT / 'packages/scene-layouts/layouts'
ID = re.compile(r'[a-z][a-z0-9-]{1,40}')
RESOURCE = re.compile(r'(https?|data|javascript)\s*:|url\s*\(', re.I)


def safe_text(text):
    """Strings that look like links or embedded resources are refused by the scene contract; defuse them."""
    return RESOURCE.sub(lambda m: m.group(0).replace(':', '：').replace('(', '（'), text)


@lru_cache(maxsize=None)
def _all():
    return {p.stem: json.loads(p.read_text(encoding='utf-8')) for p in sorted(LAYOUT_DIR.glob('*.json')) if ID.fullmatch(p.stem)}


def ids():
    return list(_all())


def layout(layout_id):
    if not isinstance(layout_id, str) or layout_id not in _all(): raise StoreError('validation', '没有这个版式')
    return _all()[layout_id]


def catalog():
    """What the page and the fill prompt need: id, name, use and fields of every layout."""
    return [{k: spec[k] for k in ('id', 'name', 'use', 'fields')} for spec in _all().values()]


def _empty(value):
    return value is None or (isinstance(value, str) and not value.strip())


def _scalar(value, field, where):
    kind = field['type']
    if kind == 'text':
        if not isinstance(value, str) or not value.strip(): raise ValueError(f'{where}: 需要文字')
        text = safe_text(re.sub(r'\s+', ' ', value.strip()))
        if len(text) > field['max']: raise ValueError(f'{where}: 最多 {field["max"]} 个字')
        return text
    if kind == 'number':
        if type(value) not in (int, float) or value != value or not field['min'] <= value <= field['max']:
            raise ValueError(f'{where}: 需要 {field["min"]}–{field["max"]} 的数字')
        rounded = round(value * 10) / 10
        return int(rounded) if rounded == int(rounded) else rounded
    if value not in field['options']: raise ValueError(f'{where}: 只能是 {" / ".join(field["options"])}')
    return value


def check_content(layout_id, value):
    """The content normalised like the TS side; raises ValueError naming the first wrong field."""
    spec = layout(layout_id)
    if not isinstance(value, dict): raise ValueError('content: 需要对象')
    unknown = [k for k in value if k not in spec['fields']]
    if unknown: raise ValueError(f'content: 没有字段 {"、".join(unknown)}')
    out = {}
    for key, field in spec['fields'].items():
        v = value.get(key)
        if field['type'] in ('list', 'rows'):
            low, high = field['items']
            if not isinstance(v, list) or not low <= len(v) <= high: raise ValueError(f'{key}: 需要 {low}–{high} 项')
            if field['type'] == 'list':
                out[key] = [_scalar(item, {'type': 'text', 'max': field['max']}, f'{key}[{i + 1}]') for i, item in enumerate(v)]
                continue
            rows = []
            for i, item in enumerate(v, 1):
                if not isinstance(item, dict): raise ValueError(f'{key}[{i}]: 需要对象')
                extra = [k for k in item if k not in field['fields']]
                if extra: raise ValueError(f'{key}[{i}]: 没有字段 {"、".join(extra)}')
                row = {}
                for name, cell in field['fields'].items():
                    if _empty(item.get(name)):
                        if cell.get('optional'): continue
                        raise ValueError(f'{key}[{i}].{name}: 必填')
                    row[name] = _scalar(item[name], cell, f'{key}[{i}].{name}')
                rows.append(row)
            out[key] = rows
            continue
        if _empty(v):
            if field.get('optional'): continue
            raise ValueError(f'{key}: 必填')
        out[key] = _scalar(v, field, key)
    return out


MAX_TEXT = 200


def check_shape(old, new, where='content'):
    """Edited words for an Agent scene: the same keys and kinds of value as its own content, any text up to 200
    characters; lists may grow or shrink (up to 20) with items shaped like the first original one."""
    if isinstance(old, dict):
        if not isinstance(new, dict) or set(new) != set(old): raise ValueError(f'{where}: 字段须与原画面一致')
        return {k: check_shape(old[k], new[k], f'{where}.{k}') for k in old}
    if isinstance(old, list):
        if not isinstance(new, list) or len(new) > 20 or (not old and new): raise ValueError(f'{where}: 列表最多 20 项')
        return [check_shape(old[min(i, len(old) - 1)], item, f'{where}[{i + 1}]') for i, item in enumerate(new)]
    if isinstance(old, bool):
        if not isinstance(new, bool): raise ValueError(f'{where}: 需要是 / 否')
        return new
    if isinstance(old, (int, float)):
        if type(new) not in (int, float) or new != new or abs(new) > 1e9: raise ValueError(f'{where}: 需要数字')
        return new
    if isinstance(old, str):
        if not isinstance(new, str) or len(new) > MAX_TEXT: raise ValueError(f'{where}: 最多 {MAX_TEXT} 个字')
        return safe_text(new)
    if old is None and new is None: return None
    raise ValueError(f'{where}: 类型须与原画面一致')
