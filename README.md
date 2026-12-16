<div align="center">

# AI Creater

**面向中文知识创作者的 Agent-First 教学视频暗房工作台**

一句话或一个选题起步：左侧对话驱动本机 Codex / Antigravity 编排文稿、版式与定制画面，右侧 30fps 实时预览与 6 轨时间轴精调，一键导出 1080P MP4 与 SRT 字幕。

<p>
  <img src="https://img.shields.io/badge/Node-22+-339933?logo=node.js&logoColor=white" alt="Node 22+"/>
  <img src="https://img.shields.io/badge/Python-3.11+-3776AB?logo=python&logoColor=white" alt="Python 3.11+"/>
  <img src="https://img.shields.io/badge/Next.js-16-000000?logo=next.js" alt="Next.js 16"/>
  <img src="https://img.shields.io/badge/Remotion-4.0-6C47FF" alt="Remotion 4.0"/>
  <img src="https://img.shields.io/badge/MCP-40%20Tools-18181B" alt="MCP 40 Tools"/>
  <img src="https://img.shields.io/badge/License-Private-dc2626" alt="License"/>
</p>

</div>

---

## 🖼️ 界面预览

### 首页 · 暗房创作启动台
![首页 · 暗房创作启动台](docs/images/home.png)

### 项目页 · Agent 对话与 6 轨 NLE 工作台
![项目页 · Agent 对话与 6 轨 NLE 工作台](docs/images/studio.png)

---

## ✨ 核心能力

### 1. 对话驱动的 Agent 工作室（`/p/:id`）
- **本机 Agent 级联切换**：输入框右下角支持在 **Codex**（`codex exec`）与 **Antigravity**（`agy acp`）间无缝切换，按模型家族与推理强度（`Low / Medium / High / Extra High`）两级级联选择；直接复用本机 CLI 登录态，本项目不收模型费。
- **上下文与长期记忆持久化**：两段式加载历史对话（HTTP JSON 全量 + SSE 增量流）、支持多会话切换与项目草稿暂存；每个项目维护可编辑长期记忆 `MEMORY.md` 与自动沉淀的近期交接 `CONTEXT.md`，切模型或新开对话自动衔接。
- **高可读对话体验**：原生安全 Markdown 渲染（标题、加粗、列表、引用、行内代码与可复制代码块），连续已完成的工具调用与思考自动折叠为紧凑单行时间线；配音等付费操作在对话流中显式确认。

### 2. Remotion 实时预览与 6 轨 NLE 剪辑
- **固定视口三栏暗房布局**：左栏 Agent 对话、中区 16:9 实时舞台 + 停靠多轨时间轴、右栏可一键收起的属性检视器（口播文案、画面与版式、配音节奏、全局字幕）。
- **6 轨帧级时间轴（30fps）**：叠加轨（文字贴片 / 高亮标注 / 贴图）、画面轨（拖拽排序、章末停留、交叠/硬切转场）、字幕轨（点击改字与拖入出点）、配音轨（波形与音量）、音效轨（上传 SFX）、背景音乐轨（上传、音量与说话压低），内置时间码、逐帧步进、缩放、吸附与 40 步撤销/重做。
- **画布交互与关键帧动画**：叠加元素支持在 16:9 画布上直接拖拽、缩放、旋转与居中吸附，支持位置/缩放/旋转/透明度的多帧关键帧补间，实时预览与最终导出 1080P MP4 完全同步。

### 3. 模版、17 套参数化版式与 Scene Agent
- **12 套视频模版（`/templates`）**：覆盖三个误区、原理拆解、对比、复盘等完整结构与分镜预览；支持将拆解提炼的爆款公式存为个人模版。
- **10 套画面主题，每支视频可以不同**：蓝图、黑板、纸刊、瑞士蓝、终端、暖色发布会、霓虹、杂志、极简白、手账。主题不只是配色：还决定背景（渐变、光斑、网格、点阵、纸纹、扫描线，可缓慢流动）、卡片样式（平面、描边、阴影、玻璃、纸片、无卡片）、标题字体与字重（含得意黑、站酷庆科黄油体、站酷快乐体、站酷小薇、马善政等 OFL 字体）、入场 / 强调 / 转场方式和节奏，同一个版式换主题气质就变。首页输入框下可选主题，默认「自动」按这句话推荐（讲代码→终端、讲数据→瑞士蓝、讲读书→纸刊、讲产品→暖色发布会……）；Agent 写完文稿会按内容再挑一次；你手动选的主题不会被模版或 Agent 换掉。项目页属性栏点一下就换主题，预览立即按新主题显示，导出时免费重渲染。
- **17 套免费参数化版式（`packages/scene-layouts`）**：标题卡、流程图、对比两栏、时间线、指标卡、终端等，按配音时间戳自动分拍，入场、卡片和标题跟随主题，改字与换主题免费重新渲染。
- **复刻爆款，风格库越用越丰富**：在「模版」页点「复刻爆款」上传一支参考视频（或从拆解库里选），本机先把它切成镜头并抽帧（免费），再由本机 **Codex** 看帧，写出风格说明（视觉 / 动效）、主题和两三个代表镜头，并与原片同一时刻左右对照修改（用你自己的 Codex 额度）。项目页右侧「参考对比」里看过后点「存进风格库」：主题、模版和镜头样例全员共享，之后任何视频都能用，Agent 写画面时也会参考这些镜头样例。只复刻风格和结构，不搬运原片的文字、人物和素材。
- **审美检查**：画面检查通过后，额外给出几项审美指标（画面满不满、文字占多少、元素多少、颜色多杂、句子讲完画面有没有动过），有参考（复刻来的模版）时和参考比，越界就用大白话提示；Agent 再对照参考画面按层次、留白、对比、动效节奏、与参考一致五项打分，不到标准就改，最多两轮，分数写进回复。只做提示，不拦截。
- **动效部件（`packages/scene-kit`）**：逐字出现、遮罩揭示、大字冲击、荧光笔、数字滚动、镜头推拉、色块擦除、弹出 / 抖动 / 光晕强调、分屏滑入，以及按主题入场的 `Enter`、按主题画卡片的 `Surface`；Agent 写定制画面时直接用，`/templates` 的「主题」「动效」页可预览。
- **Scene Agent 定制画面（`packages/scene-agent`）**：针对复杂概念章，Agent 在独立工作区编写 `Scene.tsx`，经类型检查、关键帧渲染、几何防重叠审计、空白帧检测与多时间轴鲁棒性关卡后出片。
- **火山引擎 TTS 2.0 字级对齐**：原生字级时间戳驱动字幕与画面节奏，支持项目独立音色与免费实测重对齐。

### 4. 灵感与对标拆解（`/studio`）
- **多平台热点墙**：聚合 GitHub、YouTube、X、抖音、B站、Hacker News，跨平台收入灵感篮并一键发散选题卡；支持「我已经有选题」与「从文章开始」直达项目页。
- **爆款视频拆解**：支持上传视频（本机 `whisper.cpp` 转写 + 关键帧视觉分析）、贴链接或粘贴文案，提炼结构化分镜与可复用爆款公式。

### 5. 开放 MCP Server（40 个工具）
- 内置 `python -m services.mcp`（stdio），在个人中心（`/account`）生成访问令牌即可从终端或 IDE 里的 **Codex / Antigravity / Claude Code** 直接操作项目、读写分镜稿、设版式、检查/渲染画面、调整叠加轨与关键帧、导出成片。
- **安全边界**：令牌严格限定免费白名单接口，付费操作（如配音）只能提交带估价的待确认请求，由用户在网页端确认后执行。

---

## 🏗️ 系统架构

```
浏览器（Next.js 16 · 纯暗房工作台）
  / 启动台 · /courses 全部视频 · /studio 灵感 · /templates 模版 · 主题 · 动效 · 复刻爆款 · /account 个人中心
  /p/:id Agent 工作室（左：Codex / Antigravity 对话 · 右：Remotion Player + 6 轨时间轴）
        │ HTTP / SSE
        ▼
Python API（FastAPI）──────────────────────▶ MCP Server（stdio · 40 Tools）
  账号与令牌 · 项目与记忆 · 选题与拆解 · 审核 · 视觉与叠加素材 · 任务事件流
        │
        ├── PostgreSQL（项目 · 章节 · 统一 jobs 租约表 · Agent 会话与事件）
        ├── 火山 TOS 私有桶（配音音频 · 章节渲染 · 导出 MP4 主副本）
        └── 任务执行器 services.runner
              ├── workflow 队列：火山 TTS 2.0 配音 · 实测对齐 · Scene Agent
              └── render 队列：Remotion 4.0 + FFmpeg 本机 1080P/30fps 导出与主题重渲染
```

---

## 🚀 快速开始

### 1. 前置依赖
- **Node.js 22+**、**Python 3.11+**、**ffmpeg / ffprobe**
- **PostgreSQL**（可直接用仓库自带 `compose.postgres.yaml` 启动）
- 本机安装并登录 **Codex CLI**（`codex login`）或 **Antigravity**（`agy login`）

### 2. 安装与配置

```bash
# 安装前端与渲染依赖
npm ci

# 安装 Python 后端依赖
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

# 启动本地 PostgreSQL
docker compose -f compose.postgres.yaml up -d
```

按 `.env.example` 准备两个配置文件（程序自动加载）：
- `.env.local-services`：`DATABASE_URL`
- `.env`：火山 TTS 2.0、火山 TOS 私有桶（`TOS_REGION` / `TOS_BUCKET` / `TOS_ACCESS_KEY` / `TOS_SECRET_KEY`）、`DEEPSEEK_API_KEY`；可选 `TAVILY_API_KEY`（热点检索/文章提取）、`TIKHUB_API_KEY`（抖音数据）

### 3. 启动工作台

```bash
npm run workbench          # 一键启动 API (8000) + Web (3000) + Runner，Ctrl+C 统一停止
npm run workbench:status   # 查看运行状态
```

打开 **http://127.0.0.1:3000** → 注册/登录 → 首页输入一句话开始制作视频。

<details>
<summary>常用运维与评测命令（自定义端口 / 测试 / E2E / Whisper / Scene Agent CLI）</summary>

```bash
# 端口占用时指定自定义端口
AICREATER_API_PORT=8010 AICREATER_WEB_PORT=3100 npm run workbench

# 类型检查与测试
npm run typecheck
npm test                 # TypeScript 单元测试
npm run test:workflow    # Python 后端单元测试
npm run e2e              # 浏览器 E2E（付费请求全 mock；支持 E2E_BASE_URL 指定端口）

# 对标拆解本地语音转写模型（可选，约 466MB）
brew install whisper-cpp
mkdir -p ~/.cache/aicreater/whisper
curl -L -o ~/.cache/aicreater/whisper/ggml-small.bin \
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin

# Scene Agent 单章命令行预演 / 运行（运行需 --confirm-paid）
npm run scene-agent -- run packages/scene-agent/eval/cases/rag-ch4/brief.json \
  --cues=packages/scene-agent/eval/cases/rag-ch4/cues.json
```

</details>

---

## 📂 目录结构

```
apps/web/                  Next.js 纯暗房前端（首页、作品库、灵感、模版、个人中心、/p/:id 工作室、e2e）
packages/
  scene-agent/             Scene Agent 执行引擎、模型适配层、客观关卡与 skill
  custom-scenes/           场景约定、几何审计、overlays 叠加层与关键帧补间、Remotion 导出宿主
  scene-layouts/           17 套参数化版式（Scene.tsx + JSON Schema）
  scene-kit/               画面组件库 kit.tsx（含跟随主题的动效部件）与动效示例
  scene-themes/            主题（v2：背景、卡片、字形、动效）、字体表 fonts.json、可读性校验与主题背景渲染
  video-templates/         12 套内置视频模版与示例封面
  agent-skills/            提供给本机 Codex / Antigravity 的视频制作 skill
  content-skills/          选题、拆解与内容审核 skill
services/
  api/                     FastAPI 路由（项目、Agent 会话/SSE/记忆、视觉/叠加素材、选题、模版、审核）
  agent/                   Codex / Antigravity ACP 适配器、事件流与项目工作目录（MEMORY.md / CONTEXT.md）
  mcp/                     stdio MCP Server（40 个工具）
  projects/                项目持久化、统一 jobs 租约、火山 TOS 存储同步
  visual/                  版式/定制画面渲染任务、导出与重渲染调度
  studio/                  热点墙、灵感篮、对标拆解与爆款公式
  workflow/                LLM 客户端、内容审核、配音与本地对齐
docs/                      设计文档、本地运维指南、界面截图（images/）
```

---

## 🛠️ 技术栈与文档

| 层级 | 选型 |
| :--- | :--- |
| **前端** | Next.js 16 · React 19 · TypeScript · Darkroom CSS System |
| **视频引擎** | Remotion 4.0（含 `@remotion/player` 实时预览）· FFmpeg |
| **后端与调度** | Python 3.11 · FastAPI · PostgreSQL（乐观锁 + 统一任务租约）· MCP Server |
| **AI 与语音** | 本机 Codex CLI / Antigravity ACP · DeepSeek / OpenAI 兼容模型 · 火山引擎 TTS 2.0 |
| **存储** | PostgreSQL · 火山 TOS（S3 兼容私有桶） |

- [更新日志（CHANGELOG.md）](CHANGELOG.md)
- [本地运维与 TOS 配置指南](docs/local-operations.md)
- [Agent 工作室设计文档](docs/superpowers/specs/2026-12-14-agent-studio-design.md)
- [Scene Agent 评测运行记录](packages/scene-agent/eval/runs.md)
- [第三方依赖许可审查](docs/dependency-license-review.md)

---

## ⚠️ 使用边界

- 本项目面向**个人使用**（Remotion 4.0.534 个人免费许可；字体采用 OFL 许可的 `@fontsource/noto-sans-sc`）。
- 火山 TTS 配音、服务端模型调用与 TOS 存储会产生对应服务商费用，所有付费操作均需显式确认；项目页内本机 Codex / Antigravity 对话不额外计费。
- Scene Agent 生成的场景代码在本机执行编译与渲染，具备源码约定检查但**非隔离安全沙箱**，所有成片导出前建议人工审看。
- **共享工作区**：所有登录账号都能看到、打开和编辑全部视频（卡片显示创建者），只有创建者能删除；Agent 会话、付费确认和用量仍按各自账号记录。
- 旧版 `/courses/:id` 经典工作台路由已下线并自动重定向至 `/p/:id`。
