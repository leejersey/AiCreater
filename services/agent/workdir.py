"""An agent session's working directory: output/agent/<project>/ with AGENTS.md (what this project is, the rules, the
tools) and skills/ (synced from the repository on every session start; the person's own skills in skills/mine/ stay)."""
import re as _re
import shutil
import threading
from datetime import datetime, timezone
from pathlib import Path

from services.projects.store import ROOT

AGENT_ROOT = ROOT / 'output/agent'
SKILL_SOURCES = {'scene-craft': ROOT / 'packages/scene-agent/skill', 'agent': ROOT / 'packages/agent-skills'}
_LOCK_GUARD = threading.Lock()
_PROJECT_LOCKS = {}


def _project_lock(project_id):
    with _LOCK_GUARD:
        lock = _PROJECT_LOCKS.get(project_id)
        if lock is None:
            lock = threading.Lock()
            _PROJECT_LOCKS[project_id] = lock
        return lock

AGENTS_MD = """# AI Creater 项目

你在帮用户做一支中文讲解视频（1920×1080，30fps，带配音和字幕）。项目 id：`{project_id}`。
所有操作都通过 MCP 服务 `aicreater` 的工具完成（工具默认就作用于这个项目，不用传 project_id）。

## 做一支视频的一般顺序（按用户的要求跳过或调整）
1. 弄清要讲什么、讲给谁、多长；需要灵感时用 `hot_topics`。
2. 选结构：`list_templates` / `get_template`，用 `apply_template` 套用（用户没选过主题时会换成模版的主题）。
3. 写分镜稿：`write_script`（Markdown：每段 `## [id] 标题`，下面 `### 口播`、`### 画面素材`、`### 画面意图`）。口播口语化、短句、不编造数字和事实。
   写完定主题（免费）：`get_project` 的 theme_chosen 为 true 表示用户自己选了主题，保持不变；否则用 `list_themes` 按内容挑最合适的一个
   （代码 / 命令行→终端，数据→瑞士蓝，人文 / 读书→纸刊，产品→暖色发布会，科普入门→黑板，系统原理→蓝图），`set_theme`，并一句话告诉用户选了什么、为什么。
4. 画面，二选一或混用：
   - 版式（快、免费、稳定）：`list_layouts` 看字段，`set_chapter_layout` 写画面文字。
   - 定制画面：在工作目录写 `scenes/chapter-N.tsx`（规则见 `skills/scene-craft/`，先读 `scene-contract.md`、`kit.md`），用 `check_scene` 检查，看返回的审计和关键帧图片，改到通过。
5. 配音是付费的：`request_voice` 只生成确认，告诉用户价格并请他在网页上确认，然后 `run_confirmed`，用 `wait_tasks` 等完成。
6. 配音完成后 `render_chapter` 出画面（版式或 `path=scenes/chapter-N.tsx`），`wait_tasks`，`get_project` 看结果，没通过的看 `failed_checks` 修改。如需给视频加文字贴片、高亮框/箭头标注、音效或关键帧动画，可用 `list_overlays` / `set_overlays` 编辑叠加轨（与网页时间轴共享数据）。
7. `accept_chapters` 确认，`export_video` 导出，`get_export` 拿到文件。

## 规则
- 改动前先 `get_project` 看当前状态；章节编号从 1 开始。
- 用户没给的数字、名字、结论不要写进口播或画面。
- 花钱的操作只有配音：每次都要用户确认，不要绕过。
- 你的命令只在这个工作目录里执行；不要修改工作目录以外的文件。
- 回答用中文，简短说明你做了什么、下一步是什么。

## 记忆与上下文
- `MEMORY.md` 保存本项目的长期记忆（受众、口播风格、视觉偏好、已敲定的方案与约束）。开始工作或新对话前先看它；当用户明确了新的偏好、结论或重要约定，主动更新 `MEMORY.md`。
- `CONTEXT.md` 自动记录本项目最近几轮人机对话摘要，用于切换模型或新开对话时延续上下文，无需手动覆盖。

## skill
先读 `skills/agent/video-workflow.md`（做视频的顺序和判断）和 `skills/agent/script-writing.md`（分镜稿写法）；
模版看 `skills/agent/templates.md`，版式看 `skills/agent/layouts.md`，写定制画面前读 `skills/scene-craft/`。
`skills/library/` 是大家复刻爆款后存下的风格与镜头样例（`list_scene_examples` 也能读到）：写定制画面时可以照着它们的手法改，不要照抄文字。
{recreation}
{skills}
"""


def sync(project_id):
    """Prepares the working directory and returns its path (preserving MEMORY.md, CONTEXT.md, scenes/, skills/mine/)."""
    with _project_lock(project_id):
        root = AGENT_ROOT / project_id
        (root / 'scenes').mkdir(parents=True, exist_ok=True)
        skills = root / 'skills'
        skills.mkdir(exist_ok=True)
        (skills / 'mine').mkdir(exist_ok=True)
        listed = []
        for name, source in SKILL_SOURCES.items():
            if not source.is_dir(): continue
            target = skills / name
            if target.exists(): shutil.rmtree(target, ignore_errors=True)
            shutil.copytree(source, target, ignore=shutil.ignore_patterns('*.py', '__pycache__', 'README.md'), dirs_exist_ok=True)
            if name == 'agent':
                from services.agent.skills import write
                write(target)  # templates.md and layouts.md, generated from the repository's data
            listed += [f'- `skills/{name}/{p.relative_to(target)}`' for p in sorted(target.rglob('*.md'))]
        write_library(skills / 'library')
        listed += [f'- `skills/library/{p.relative_to(skills / "library")}`' for p in sorted((skills / 'library').rglob('*.md'))]
        listed += [f'- `skills/mine/{p.relative_to(skills / "mine")}`（用户自己的）' for p in sorted((skills / 'mine').rglob('*.md'))]
        recreation = RECREATION_MD if (root / 'reference' / 'shots.json').is_file() else ''
        (root / 'AGENTS.md').write_text(AGENTS_MD.format(project_id=project_id, skills='\n'.join(listed) or '（暂无）', recreation=recreation), encoding='utf-8')
        return root


RECREATION_MD = """
## 这是一个复刻项目
`reference/` 里是参考视频切好的镜头（`get_reference` 列出每个镜头的时间和帧）。按 `skills/agent/recreate.md` 做：
看帧 → 写 `recreation/style.md`（视觉 / 动效）→ 写 `recreation/theme.json` 并 `check_theme` → 挑 2–3 个代表镜头写成章节并 `check_scene`
→ `compare_reference` 对照修改 → `propose_recreation`。只复刻风格和结构，不搬运原片的文字、人物和素材；存进风格库由用户在网页上确认。
"""


def write_library(directory):
    """skills/library/: the shared library's templates with scene examples (from recreations), one Markdown file each."""
    import shutil as _shutil
    from services.studio import library
    if directory.exists(): _shutil.rmtree(directory, ignore_errors=True)
    if not library.connected(): return
    from services.studio.templates import Templates
    try: templates = Templates(library._store).examples()
    except Exception: return  # the library is a help, never a reason for a session not to start
    if not templates: return
    directory.mkdir(parents=True, exist_ok=True)
    index = ['# 风格库里的镜头样例', '', '复刻爆款后存下的模版：主题、风格说明和几个画好的镜头。照它们的手法（构图、入场、强调、节奏）改成你的内容，不要照抄文字。', '']
    for t in templates:
        slug = _re.sub(r'[^\w\u4e00-\u9fff-]+', '-', t['name']).strip('-')[:30] or t['id'][:8]
        lines = [f"# {t['name']}", '', f"- 主题：`{t['theme']}`（`set_theme` 可直接用）", f"- 模版 id：`{t['id']}`（`apply_template` 可套用）"]
        if t.get('summary'): lines.append(f"- 适合：{t['summary']}")
        if t.get('guide'): lines += ['', '## 风格说明', '', t['guide']]
        for e in t['examples']:
            lines += ['', f"## 样例：第 {e['chapter']} 章", '', '```tsx', e['source'], '```']
        (directory / f'{slug}.md').write_text('\n'.join(lines) + '\n', encoding='utf-8')
        index.append(f"- `{slug}.md`：{t['name']}（主题 `{t['theme']}`，{len(t['examples'])} 个样例）")
    (directory / 'index.md').write_text('\n'.join(index) + '\n', encoding='utf-8')


SKILL_NAME = _re.compile(r'[\w\u4e00-\u9fff-]{1,40}')
MAX_SKILL = 32 * 1024
MAX_MEMORY = 32 * 1024


def read_memory(project_id):
    path = AGENT_ROOT / project_id / 'MEMORY.md'
    if not path.is_file(): return {'markdown': '', 'updated_at': None}
    stat = path.stat()
    return {'markdown': path.read_text(encoding='utf-8'),
            'updated_at': datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat()}


def write_memory(project_id, markdown):
    if not isinstance(markdown, str) or len(markdown.encode('utf-8')) > MAX_MEMORY:
        raise ValueError('项目记忆须不超过 32 KB')
    root = sync(project_id)
    path = root / 'MEMORY.md'
    cleaned = markdown.strip()
    if not cleaned:
        if path.exists(): path.unlink()
        return {'markdown': '', 'updated_at': None}
    path.write_text(cleaned + '\n', encoding='utf-8')
    stat = path.stat()
    return {'markdown': cleaned, 'updated_at': datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat()}


def read_context(project_id):
    path = AGENT_ROOT / project_id / 'CONTEXT.md'
    if not path.is_file(): return ''
    return path.read_text(encoding='utf-8').strip()


def write_context(project_id, markdown):
    root = AGENT_ROOT / project_id
    root.mkdir(parents=True, exist_ok=True)
    path = root / 'CONTEXT.md'
    cleaned = (markdown or '').strip()
    if not cleaned:
        if path.exists(): path.unlink()
        return
    path.write_text(cleaned + '\n', encoding='utf-8')


def skills(project_id):
    """Every skill an agent of this project can read: the repository's and the person's own (skills/mine/)."""
    root = sync(project_id) / 'skills'
    return [{'name': p.stem, 'path': str(p.relative_to(root.parent)), 'mine': p.parent.name == 'mine' and p.parent.parent == root}
            for p in sorted(root.rglob('*.md'))]


def write_skill(project_id, name, markdown):
    if not isinstance(name, str) or not SKILL_NAME.fullmatch(name): raise ValueError('skill 名称须为 1–40 个字母、数字、汉字或连字符')
    if not isinstance(markdown, str) or not markdown.strip() or len(markdown.encode('utf-8')) > MAX_SKILL: raise ValueError('skill 内容须为 1–32 KB 的 Markdown')
    path = sync(project_id) / 'skills' / 'mine' / f'{name}.md'
    path.write_text(markdown, encoding='utf-8')
    sync(project_id)  # list it in AGENTS.md
    return {'name': name, 'path': str(path.relative_to(AGENT_ROOT / project_id))}


def delete_skill(project_id, name):
    if not isinstance(name, str) or not SKILL_NAME.fullmatch(name): raise ValueError('skill 名称无效')
    path = AGENT_ROOT / project_id / 'skills' / 'mine' / f'{name}.md'
    if not path.is_file(): raise FileNotFoundError(name)
    path.unlink(); sync(project_id)
    return {'deleted': name}
