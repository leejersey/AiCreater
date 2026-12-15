# Agent 工作室：左边对话、右边编辑（设计，2026-12-15）

取代 2026-12-14 计划里第二至第四期的做法（第一期的版式、模版保留，变成工具和 skill）。

用户的要求：不要写死的流程。项目页左边是 Agent 对话框，Agent 通过 MCP 使用本机的 Codex 和 Antigravity（Gemini）；用户靠对话或 skill 来做视频；右边是视频编辑区。

已确认：
- Agent 用本机的 Codex / Antigravity，走用户自己的账号，项目这边不付模型费。
- 固定流程页面收成工具，界面只留 Agent + 编辑器。热点和拆解保留为右侧标签页和 Agent 工具。
- 编辑区第一版做预览、章节时间线和属性面板。
- 同一个 MCP 服务也让终端或 IDE 里的 Codex / Antigravity / Claude Code 直接连接。

## 1. 结构

```
浏览器 /p/:id
 ├─ 左：Agent 面板 ── SSE ──┐
 └─ 右：编辑区 ──── SSE ──┐ │
                          │ │
FastAPI ──────────────────┤ ├─ Agent 会话管理（services/agent/）
 ├─ 项目数据 / 任务 / 渲染 │ │    ├─ Codex 适配：codex exec --json（resume 续接）
 └─ 事件流（已有 SSE）     │ │    └─ Antigravity 适配：agy acp（ACP stdio）
                          │ │         ↓ 两者都挂上同一个 MCP 服务
MCP 服务（services/mcp/）──┴─┴─ 工具 → 调用 FastAPI（以当前用户的身份）
```

- **MCP 服务是核心**。所有能力都是工具，网页左侧的 Agent 和外部 IDE 里的 Agent 用的是同一套。工具只通过 HTTP API 操作数据，权限和计费确认都沿用现有接口。
- **Agent 会话**
  - 每个项目一个工作目录 `output/agent/<project>/`，里面放 `AGENTS.md`（项目说明和规则）、`skills/`（从仓库同步），以及 Agent 写的定制画面草稿。
  - 后端用这个目录启动所选的 CLI，把输出转换成统一的事件（消息、思考、工具调用、工具结果、需要确认、结束），存进数据库，经 SSE 推给左侧面板。
  - 断线后可以续看，刷新页面后可以接着对话：Codex 用 `exec resume <session>`，ACP 用 `session/load`。
- **鉴权**
  - 网页启动的会话：后端为这次会话签发一个短期令牌（只能操作这个项目、30 分钟后失效），通过环境变量交给 MCP 子进程。
  - 外部 IDE 连接：在个人中心创建个人令牌（原计划的「访问令牌」）。
- **沙箱**
  - Codex 用 `--sandbox workspace-write`，只能写自己的工作目录；网络只通过我们的 MCP 工具出去。
  - agy 使用 `--sandbox` 并设置工作目录。
  - 两者都不传 `--dangerously-*` 参数。
  - Agent 自己运行命令时，权限请求转成左侧面板里的「允许 / 拒绝」。

## 2. 工具（MCP，名字统一加 `aicreater_` 前缀）

| 组 | 工具 | 费用 |
|---|---|---|
| 项目 | `get_project`（标题、主题、章节、状态、模版）、`set_title`、`set_theme` | 免费 |
| 文稿 | `get_script`、`write_script`（整稿 Markdown 分镜格式）、`edit_chapter`（口播）、`split / merge / delete / reorder_chapter` | 免费 |
| 灵感 | `hot_topics`（热点墙一列）、`search_web`（Tavily，计入检索次数）、`breakdown_video`（拆解参考视频） | 检索计费；拆解需确认 |
| 模版与版式 | `list_templates`、`get_template`、`apply_template`、`list_layouts`、`set_chapter_layout`（版式 + 字段） | 免费 |
| 画面 | `render_chapter`（按版式或定制源码出画面，走全部关卡）、`write_scene`（写定制 `Scene.tsx`）、`check_scene`（只跑检查，返回审计结果和关键帧路径）、`get_frames` | 免费（本机渲染） |
| 声音 | `voice_chapter` / `voice_all`（火山 TTS） | **付费：先返回估价，左侧面板确认后才执行** |
| 编辑 | `set_hold`、`set_transition`、`set_bgm`、`set_caption_style` | 免费 |
| 审核与导出 | `review`（内容审核）、`export`、`get_export` | 免费 |
| 任务 | `task_status`、`wait_task`（长任务，返回进度） | 免费 |

- 「定制画面」交给 Codex 或 Gemini 自己写：在工作目录写 `Scene.tsx`，调用 `check_scene` 看审计结果，改到通过后再 `render_chapter`。我们自己的 Scene Agent 循环（付费 API）不再是主路径，保留为可选工具。
- 付费确认：MCP 工具返回「需要确认」和估价，后端同时在左侧面板弹出确认卡。用户点确认后生成一次性确认码，工具调用带上确认码重试才会执行。外部 IDE 里由用户在对话里回复确认码。

## 3. skill（`packages/agent-skills/`，同步到每个工作目录）

- `video-workflow`：做一支视频的一般顺序和可跳过的步骤（选题 → 文稿 → 版式 / 画面 → 配音 → 检查 → 导出），用到的工具，以及什么情况下要先问用户。
- `script-writing`：由现有的内容 skill（文稿、钩子、去 AI 味……）整理而来。
- `templates`：每套模版的结构说明（由 `template.json` 生成，相当于 Motion.md）。
- `layouts`：每个版式的用途、字段和示例。
- `scene-craft`：由 Scene Agent 的 skill（场景约定、动效、组件库、工艺、自查清单）整理而来，供 Codex / Gemini 写定制画面时阅读。
- 用户可以在项目里加自己的 skill（写在工作目录的 `skills/` 下），Agent 按需读取。

## 4. 页面

- **首页 / 作品库**：新建项目时只要一句话，比如「做一个讲 MCP 的 2 分钟视频」，也可以留空，建好后进入项目页。
- **项目页 `/p/:id`**，左右两栏，宽度可拖动：
  - **左栏 Agent**
    - 顶部选择 Agent（Codex / Antigravity，显示是否已安装、已登录）和模型。
    - 对话流：消息、可折叠的思考、工具调用卡片（参数、结果、耗时）、需要确认的卡片（付费估价、命令权限）。
    - 输入框：支持 `/skill 名称` 和 `@第 3 章` 引用。
    - 停止按钮。
  - **右栏标签页**
    - **编辑**（默认）：上方预览播放器（整片或当前章，按已确认或最新版本拼接）；中间章节时间线（按时长成比例，可拖动排序、设停留和转场，加背景音乐轨）；下方属性面板（口播、版式和字段、主题、强调色）。手改和 Agent 改的是同一份数据，变化实时出现在两边。
    - **文稿**：整稿的 Markdown 分镜，可以直接编辑。
    - **灵感**：热点墙和对标拆解，内容不变。看中的内容可以「发给 Agent」。
    - **任务与费用**：本项目的任务、花费、导出记录。
- 旧页面 `/studio`、`/courses/new`、`/courses/:id` 下线，原有功能改为工具和标签页。旧项目在新页面里照常打开（数据结构不变）。

## 5. 数据

- 新表
  - `agent_sessions`：`project`、`agent`（codex / agy）、`external_session_id`、`state`、`created_at`。
  - `agent_events`：`session`、`seq`、`kind`、`payload`，用于回放和断线续看。
  - `api_tokens`：个人令牌和会话令牌，数据库只存哈希。
  - `confirmations`：付费确认码，一次性，带过期时间。
- 编辑数据放在项目 `config` 里：`timeline`（顺序、`hold`、`transition`）、`bgm`、`caption_style`。章节画面的版式和文字沿用第一期的版式计划。

## 6. 风险

- **CLI 的协议会变**：`codex exec --json` 的事件格式和 ACP 都可能变。适配层要窄，每种 Agent 一个文件，配契约测试（录一段真实输出做回放），版本不兼容时在顶部提示。
- **登录态**：用户没登录 Codex 或 agy 时，Agent 面板给出「在终端运行 `codex login` / `agy login`」的提示，我们不代管凭据。
- **本机执行**：Agent 能在自己的工作目录里运行命令。这只是本机开发工具，不是多用户安全沙箱，界面上要写明。
- **速度和质量取决于所选的 Agent**：版式这条路径快且稳定；定制画面因模型而异。左侧面板里可以随时换 Agent 重做某一章。
