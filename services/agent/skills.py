"""Skills generated from the repository's data for a session's agent: templates.md (every template's structure, like a
Motion.md) and layouts.md (every layout's use and fields). Written into skills/agent/ on each session start."""
from services.studio.templates import builtin
from services.visual.layouts import catalog


def _field(name, f):
    if f['type'] == 'text': return f'`{name}` {f["label"]}（≤{f["max"]} 字{"，可选" if f.get("optional") else ""}）'
    if f['type'] == 'number': return f'`{name}` {f["label"]}（数字 {f["min"]}–{f["max"]}{"，可选" if f.get("optional") else ""}）'
    if f['type'] == 'choice': return f'`{name}` {f["label"]}（{" / ".join(f["options"])}）'
    low, high = f['items']
    if f['type'] == 'list': return f'`{name}` {f["label"]}（{low}–{high} 条，每条 ≤{f["max"]} 字）'
    return f'`{name}` {f["label"]}（{low}–{high} 项，每项：' + '；'.join(_field(k, c) for k, c in f['fields'].items()) + '）'


def layouts_md():
    lines = ['# 版式', '', '设计好的画面：选一个版式、按字段写文字（`set_chapter_layout`），出画面免费、几十秒。'
             '文字不要超过字数上限；数字类版式只用用户给的真实数字。', '']
    for spec in catalog():
        lines += [f'## `{spec["id"]}` {spec["name"]}', '', spec['use'], '']
        lines += [f'- {_field(k, f)}' for k, f in spec['fields'].items()] + ['']
    return '\n'.join(lines)


def templates_md():
    lines = ['# 模版', '', '每个模版是一支视频的成熟结构：几章、每章做什么、用什么手法和版式、主题与节奏。'
             '`apply_template` 套用（同时换成模版的主题），文稿按步骤写，每章用建议的版式。', '']
    for t in builtin().values():
        f = t['formula']
        lines += [f'## `{t["id"]}` {t["name"]}', '', f'{t["summary"]}（适合：{f["fits"]}；约 {t["duration"][0]}–{t["duration"][1]} 秒；主题 `{t["theme"]}`）', '',
                  f'- 开场句式：{f["hook_pattern"]}']
        lines += [f'- 第 {i} 步 **{s["role"]}**（约 {s["seconds"]} 秒）：{s["does"]}；手法：{s["technique"]}；版式：{"、".join(f"`{x}`" for x in t["layouts"][i - 1])}'
                  for i, s in enumerate(f['steps'], 1)]
        lines += [f'- 节奏：{f["rhythm"]}', f'- 画面：{"；".join(f["visual_rules"])}', f'- 结尾：{f["ending"]}', f'- 避免：{"；".join(f["avoid"])}']
        if t.get('guide'): lines.append(f'- 做法：{t["guide"]}')
        lines.append('')
    return '\n'.join(lines)


def write(directory):
    directory.mkdir(parents=True, exist_ok=True)
    (directory / 'layouts.md').write_text(layouts_md(), encoding='utf-8')
    (directory / 'templates.md').write_text(templates_md(), encoding='utf-8')
