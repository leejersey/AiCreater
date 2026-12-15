<p align="center">
  <strong>AI CREATER</strong>
</p>

<p align="center">
  从文稿到成片的 AI 教学视频生成平台
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Node-22+-339933?logo=node.js&logoColor=white" alt="Node 22+"/>
  <img src="https://img.shields.io/badge/Python-3.11+-3776AB?logo=python&logoColor=white" alt="Python 3.11+"/>
  <img src="https://img.shields.io/badge/Next.js-16-000?logo=next.js" alt="Next.js"/>
  <img src="https://img.shields.io/badge/Remotion-4.0-6C47FF?logo=data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0id2hpdGUiPjxwYXRoIGQ9Ik0xMiAyQzYuNDggMiAyIDYuNDggMiAxMnM0LjQ4IDEwIDEwIDEwIDEwLTQuNDggMTAtMTBTMTcuNTIgMiAxMiAyem0wIDE4Yy00LjQxIDAtOC0zLjU5LTgtOHMzLjU5LTggOC04IDggMy41OSA4IDgtMy41OSA4LTggOHoiLz48L3N2Zz4=&logoColor=white" alt="Remotion"/>
  <img src="https://img.shields.io/badge/License-Private-red" alt="License"/>
</p>

---

## 📖 项目简介

AI Creater 是一个面向**中文知识教学**的 AI 视频生成系统。输入教学文稿或主题，系统拆分章节、配音并按真实音频对齐字幕，再由 Scene Agent 逐章生成画面并出片，最终输出 **1080P / 30FPS 的 MP4 视频与 SRT 字幕文件**。

```
一句话或一个选题 → 项目页（/p/:id）：左边 Agent（本机 Codex / Antigravity，经 MCP 调本项目的工具，自动衔接项目记忆与上下文）写文稿、套模版、出画面（版式或定制代码，过自动检查）、申请配音（付费，你确认）→ 右边 Remotion 实时预览、6 轨时间轴与属性检视器随时精调 → 导出 MP4 + SRT
```

**Scene Agent**：像 Codex 一样，给 Agent 一份分镜稿（口播 + 实测时间轴）和一套 skill，它在工作目录里自己写场景代码、渲染、看审计报告、修改，直到通过客观检查，再用现有配音和字幕出片。换模型只改配置；设计目标是模型越强、画面越好（尚未用更强模型对照验证）。RAG 课程 8 章已全部由 DeepSeek（开启思考）独立完成。

> 每次更新的内容与时间见 [CHANGELOG.md](CHANGELOG.md)。

---

## 🖼️ 界面预览

### 首页 · 暗房创作启动台
![首页 · 暗房创作启动台](docs/images/home.png)

### 项目页 · Agent 对话与多轨 NLE 工作台
![项目页 · Agent 对话与多轨 NLE 工作台](docs/images/studio.png)

> 早期的模板流程（DeepSeek 自动分镜 → 9 种模板画面）和定制视觉流程已于 2026-11-02 删除，代码见 git 历史。这些流程留下的任务记录、候选与版本表已在 2026-11-03 的数据库迁移中删除。

---

## ✨ 核心特性

### 🧭 选题（`/studio`）：每个视频从这里开始

流程强绑定：**① 选题 → ② 文稿 → ③ 审核 → ④ 配音与画面 → ⑤ 导出**。首页「开始选题」、作品库「新选题」都进入选题页；文稿页（`/courses/new?topic=<id>`）必须带着一个已定选题，没带时回到选题页（本机老草稿会按它的标题自动记成一个选题）；课程保存它的选题，工作台进度条第一步就是「选题」。

- **热点墙**：X、抖音、GitHub、YouTube 四列（「更多来源」里还有 B站热门、Hacker News），按类型看当下的热点话题和热门项目：AI（默认）、编程、产品、商业、科普、「我的领域」（账号关键词），也可以临时加一个关键词；时间范围今天 / 本周。类型、时间、关键词都写在网址里。
  - 来源：GitHub 搜索接口（近期新建、按星数；可选 `GITHUB_TOKEN`）、YouTube Data API（配 `YOUTUBE_API_KEY`；没配时用 Tavily 检索 youtube.com）、X 用 Tavily 检索 x.com（官方接口付费，界面标明「检索结果」）、抖音用 TikHub（配 `TIKHUB_API_KEY`，否则这一列显示配置说明）、B站全站热门、Hacker News（Algolia 搜索）。
  - 每列独立加载、单独报错和重试；没配置的来源不占列，顶部一行说明缺哪个 Key；检索来源的列头写明「检索结果 · 按相关度」。服务端按「来源 × 类型 × 时间 × 关键词」缓存 2 小时，所有账号共用；每个账号每天手动刷新最多 10 次。
  - 「分平台 / 综合」切换：综合视图把各平台的排名交错合并（热度不跨平台比较），并标出来源；在以前选题里用过的热点标「已用过」，可一键隐藏。
  - 点卡片空白处就能收进 / 移出灵感篮（可连续点选多条），操作按钮悬停时出现；「详情」展开完整信息，GitHub 项目显示 README 开头。
- **灵感篮与发散**：热点可以跨平台收进灵感篮（最多 8 条，存服务端），每条可以写一句为什么收它；篮子上方可写「我的想法」（如「讲给新手」「想做对比」）。备注和想法只作为方向交给模型，不进证据包。「用这些发散」生成 4–6 张选题卡，单条热点的「发散」生成 3 张（`daily-topics` skill v4，改编自 yanhua1010 trend-radar，MIT；每次一个模型调用，计费，每天最多 20 次）。发散在后台进行（执行器处理，出现在任务托盘），可以继续浏览热点，完成后提示「新的选题卡 · 查看」。
- **选题卡**：写明判断、角度、开场、评分理由、证据、来源热点，以及讲法和章节；可筛选、收藏、并排对比。按批次切换以前发散的结果（每次发散 / 每日自动各一批），「收藏的选题卡」跨批次列出。
- **检索要花钱的列按需加载**：X、YouTube（未配 `YOUTUBE_API_KEY` 时）走 Tavily 检索，没有缓存时显示「加载检索结果」，点了才检索；缓存过期的显示「旧缓存 · 更新」。每次检索都计入个人中心的「检索（Tavily）」次数。
- **定下选题**：「定下这个选题 →」记录一条已定选题（标题、角度、补充想法、来源热点、证据包、可选的爆款公式），然后进入文稿页。快速通道：「我已经有选题」（手填一句话，可勾选灵感篮里的热点作为依据）和「从文章开始」（文章作为选题，文稿页点「按文章生成文稿」）。「我的选题」列出所有已定选题和做成的课程，可搜索、归档（可恢复，归档后热点不再显示「已用过」）和删除。从选题卡定下的选题自带讲法（结构 + 章节），文稿页直接「生成大纲」，不用再想一轮讲法；「换个讲法」才回到讲法发散。
- **每日自动生成**：开启后每天 7 点后用「我的领域」的热点自动发散一次（计费）。
- **拆解库（爆款视频解析）**：上传对标视频（mp4 / mov / webm，10 分钟、200MB 以内）、贴链接（B站 / YouTube 公开字幕、文章正文）或粘贴文案。上传的视频在本机用 whisper.cpp 转写口播（简体、带时间），抽关键帧（前 3 秒每秒一张，再取变化最大的镜头）交给看图模型描述画面，再由 `video-breakdown` skill（改编自花叔 huashu-douyin-script，MIT）出拆解卡：前 3 秒文案 / 视觉钩子与强度、带时间的分镜段落、节奏、画面手法、转化、合规、可复制与不可复制要素。勾选 1–5 张提炼「爆款公式」（可修改；改过之后要重新确认），点「用这个公式定选题」，下一个定下的选题会带上它（保存在服务端，跨标签页保留；选题卡的「定下」按钮会标「+ 公式」）。上传显示进度；失败的拆解可「重试」，拆解和公式都可删除（同时删除本机视频与关键帧）。原视频保留 7 天，转写、关键帧和拆解卡长期保留。
- **从选题到可溯源的文稿**：选题的证据和爆款公式随「定下选题」进入文稿页；大纲按公式的步骤与时长排章节，Markdown 分镜文稿只能用证据包（与课程证据包同编号 E1、E2…）里的事实，用到事实的段落在画面素材末尾写「依据：[E1][E3]」，口播里不出现编号（出现会被要求重写），给 Agent 的分镜稿会去掉这些编号。内容审核优先按段落标注的证据溯源，引用不存在的编号会提醒。
- 标签（热点 · 对标拆解 · 我的选题）写在网址里（`/studio?tab=breakdowns`），刷新不丢。

### 📝 文稿页（`/courses/new?topic=…`）与爆款文稿工作流
- 顶部固定显示当前选题（来自选题卡 / 自己的选题 / 从文章开始，以及角度和来源热点），可以「换一个选题」；每个选题有自己的本机草稿，切换选题互不覆盖。
- 原来的「热点与爆款参考」弹窗（关键词检索、今日热榜、链接导入、三平台方案）已由选题页的热点墙取代，界面和对应接口都已移除，只保留文章链接提取（`/api/research/extract`，「从文章开始」用）。
- **长文 / 笔记一键转视频脚本（弹窗）**：在选题页「从文章开始」定下选题后，文稿页点「按文章生成文稿」打开；支持粘贴 20–25000 字长文、贴文章链接提取正文或导入本地 `.md / .txt` 文件，按目标时长（1 / 3 / 5 / 8 分钟）忠于原文事实提炼干货、重构前 3 秒钩子并产出带视觉弹药的分镜文稿。
- **博主口吻 / 人设档案（弹窗）**：内置 3 套预设并支持自定义称呼、语气、口头禅、禁用词、结尾引导语与历史样稿（按账号存于本机），全链路保持统一频道口吻。
- **想几种讲法 & 卡片内大纲**：选题卡带来的讲法直接可用；手填的选题点「想几种讲法」，AI 给出 4 种结构各不相同的讲法（可换一批、合并两种或自己说一种）；选定后在卡片内编辑大纲（标题、要点、画面构想、预计秒数，支持追问调整与退回上一版）。「更多设置」（受众、时长、主题、格式、要点）以弹窗承载，顶栏支持「专注构思 / 双栏 / 专注文稿」视图切换。
- **按阶段出现的工具**：有文稿后工具条分成「改写」（开场钩子、去 AI 味）和「检查」（内容审核、文稿体检）两组，另有「长文转脚本」；发布套件在工作台。本机草稿按选题自动恢复（顶部可「丢弃，重新开始」并撤销），不锁表单；清除带入的资料或公式可撤销。
- **审核标在文稿里**：预审后，分镜卡片每段列出本段断言（有来源 / 二手 / 找不到来源，悬停看证据）；带了证据包时编辑区上方可展开证据包，卡片里点 E1、E2… 即可写入或去掉「依据：[E…]」；审核报告里点段落名跳到对应卡片。套用爆款公式时，大纲每章标出对应的公式步骤，章数或总时长偏离公式会提示。
- **分镜卡片编辑与文稿抛光**：
  - 支持 **分镜卡片视图 / Markdown 源码** 一键切换，卡片按段显示预计秒数与超长预警，每段支持 **「AI 改这段」** 局部重写（压缩时长 / 加生活例子 / 补强画面素材 / 自定义意见），均带 Toast 一键撤销。
  - 提供 **「开场钩子 3 选 1」**（反常识 / 痛点 / 悬念，一键替换第 1 段口播）与 **「一键去 AI 味」**（口语化短句润色）。
  - **配音前文稿体检 & AI 毒舌审稿**：零成本实时检测 AI 套话、单段超 110 秒、空画面素材与超长句；AI 审稿输出四维评分与 3–5 条可执行建议，每条建议支持 **「一键采纳自动改写」**。
  - **多平台发布套件**：一键生成 5 个高点击标题、封面主副大字、平台简介、话题标签与置顶引导评论（在工作台使用，一键复制）。
- **内容审核（事实溯源）**：口播里的数字、百分比、年份、「研究显示」一类说法和具名论文 / 机构，逐条对照证据包（选题带来的事实及来源）：有来源 ✅、二手来源 ⚠️（来源本身只是转述、没给出处）、找不到来源 ❌；另查广告法绝对化用语、医疗 / 投资 / 保证类敏感说法、AI 套话和时长。文稿页可随时免费预审；带证据包创建的课程在工作台顶栏显示审核状态，**有阻断项时不能配音、整片自动生成或 Agent 生成**（章节的「下一步」会直接提示「先通过内容审核」并打开审核报告），可修改口播或逐条「我已核实」并写明依据；改了口播需重新审核。提醒和建议（长句、广告法用语、AI 套话、画面素材为空…）不挡配音，每条都可以「采纳」或「忽略」：长句「拆成短句」会在逗号处断开并打开对应章节的口播（未保存，检查后再保存），其他项「去修改」会打开该章并选中原文；忽略的项排到最后、可随时恢复，重新审核后仍保留。可选让 AI 判断规则对不上的转述（计费）。
- **整理口播章节 & 编辑章节（免费）**：进入工作台后按口播拆分章节（最多 20 章），工作台内支持修改口播、从光标处拆分（带前后段预计秒数实时预览）、与下一章合并、删除章节（10 秒内可撤销）。

Markdown 使用固定格式：每段 `## [s1] 标题`（ID 唯一），依次包含 `### 口播`、`### 画面素材`、`### 画面意图`。口播只写纯文本；`### 画面素材` 作为给动画师的视觉弹药（数据卡片、对比项、流程节点、代码围栏等），仅纯过渡段填“无”。最多 20 段、Markdown 共 24000 字符、口播共 4000 Unicode 码点。只有口播参与配音和字幕；与章节口播完全一致的段落，其标题、画面素材和画面意图会写进该章给 Agent 的分镜稿。

### 🎙️ 配音与对齐
- **火山 TTS 2.0**：原生字级时间戳，自动字幕对齐，短句组合可读字幕
- **实测对齐（免费）**：按已有音频重算每句的时间轴，Scene Agent 按这些时间点安排画面变化
- **项目独立音色**：每门课程可设置独立音色 ID，不影响其他项目

### 🧩 模版与版式（`/templates`）

- **模版**：一支视频的完整做法——分几段、每段讲什么（与爆款公式同构）、每段用什么版式、主题和节奏。内置 12 套（三个误区、A 还是 B、五分钟上手、一个数字讲透、我踩过的坑、新闻速评、工具清单、原理拆解、案例复盘、趋势判断、反常识、问答），每套附每章的示例画面（本机渲染，`npx tsx scripts/templates-preview.ts` 重新生成）。在 `/templates` 浏览、按类型筛选；选了模版再去定选题，或在文稿页「选模版」（按选题的讲法推荐）。对标拆解确认的公式可以「存为模版」，进「我的模版」。
- **版式**（`packages/scene-layouts/`）：17 个手写的参数化画面（标题卡、大数字、提问钩子、对比两栏、误区与事实、步骤、时间线、柱状对比、指标卡、终端、金句、对话、流程图、清单、要点总结、结尾号召、概念拆解）。每个版式是一份符合场景约定的 `Scene.tsx`，画面上的文字都放在顶部的 `const content = {…}` 里，字段说明在同名 JSON。版式只用组件库与主题色，按 `timing.cues` 分拍，换主题、重新配音都不用重新生成；文字长了会缩小字号或换行。`npx tsx scripts/layouts-check.ts` 用示例文字在多种主题与句数下跑一遍全部关卡。
- **按版式出画面**：工作台「画面版式」里，一次内容模型调用（计费、几秒到几十秒）为每章挑版式并写出画面文字（套了模版时按模版每一步建议的版式）；每章的版式和文字都能手改；出画面在本机进行，**不调用模型、免费**，同样经过编译、几何审计、空白帧和另一套时间轴的检查。也可以「配音并按版式生成整片」：只有配音计费。
- **改画面文字（免费）**：已通过检查的版本，版式画面按字段改，Agent 画面按它自己的 `content` 改（字段不变、文字可改），保存后本机重新检查并渲染；文字放不下会说明是哪项检查没过，原版本保留。

### 💬 项目页（`/p/:id`）：左边 Agent，右边 NLE 剪辑工作台

整站采用统一**纯暗房风（Darkroom Studio）**界面（52px 全局顶栏、首页创作启动台与最近作品网格、16:9 暗房作品画廊，以及统一收口的灵感页、模版库与个人中心）。项目页为固定视口三栏 NLE 布局：

- **开始**：首页大指令盒写一句「想做一支什么样的视频」（支持快捷模板起手），或在灵感页定下一个选题，就会新建项目并打开项目页，这句话（或选题、角度、想法、文章正文）就是给 Agent 的第一条消息。
- **单行 Studio Header**：合并返回、项目标题、居中分段视图切换（`编辑 | 文稿 | 灵感 | 任务与费用`）与项目操作（内容审核、主题与音色）。
- **旧路由兼容**：早期的经典分步工作台（`/courses/:id`）与独立文稿向导页（`/courses/new`）已下线移除；访问旧的 `/courses/:id` 链接会自动重定向至 `/p/:id`。
- **左边 Agent 对话面板**：
  - **级联式 Agent / 模型 / 推理强度选择器**（输入框右下角）：支持切换本机 `Codex`（`codex exec`，各模型独立推理强度 `Low / Medium / High / Extra High`）与 `Antigravity`（`agy acp`，按模型家族分组与档位切换，启动时隔离无关全局插件并启用自动执行模式）；均使用本机 CLI 登录账号，本项目不收模型费。
  - **上下文与长期记忆持久化**：两段式加载（先 HTTP JSON 拉满历史，再接 SSE 增量流）、顶栏历史对话切换下拉、按项目读写长期记忆 `MEMORY.md` 与自动沉淀的近期对话交接 `CONTEXT.md`（切模型、开新会话或刷新页面自动带入），输入框草稿按项目自动暂存。
  - **Markdown 渲染与紧凑工具时间线**：助手回复支持标题、加粗、列表、引用、行内代码与可一键复制的代码块；工具调用与思考收敛为紧凑单行，连续 3 条及以上已完成步骤自动折叠；权限请求与配音等付费确认直接在对话内交互；输入框支持 `/` 引用 skill、`@` 引用章节。
- **右边 NLE 编辑区（舞台 + 6 轨时间轴 + 右侧可折叠属性检视器）**：
  - **30fps 实时预览（`@remotion/player`）与画布交互**：支持实时预览与已导出成片 MP4 切换；叠加元素可在 16:9 画布上直接拖拽、缩放、旋转并显示居中吸附参考线。
  - **6 轨帧级时间轴**：叠加轨（文字贴片 / 高亮标注 / 贴图）、视频画面轨（拖拽调序、章末停留、交叠/硬切转场）、字幕轨（点击内联改字、拖动入出点）、配音轨（静音/音量）、音效轨（上传 SFX）、背景音乐轨（上传、音量与说话压低）；内置时间码、逐帧步进、缩放适配、吸附及 40 步撤销/重做。
  - **叠加层检视器与关键帧动画**：选中叠加项可调文字、样式、入场动效与多帧关键帧补间（位置 / 缩放 / 旋转 / 透明度），预览与导出 MP4 保持一致。
  - **右侧属性检视器（可一键收起）**：独立滚动展示当前章口播、画面与版式、配音与节奏、全局字幕样式。另有「文稿」（整份分镜稿，保存后重建章节）、「灵感」（GitHub / Hacker News / B站热点，一键发给 Agent）、「任务与费用」（导出、内容审核、发布文案、花费）。

### 🔌 MCP：让 Codex / Antigravity / Claude Code 来做视频

- 本项目是一个 MCP 服务（`python -m services.mcp`，stdio），**30 个工具**：项目与文稿（建项目、读写整份分镜稿、改 / 拆 / 合 / 删章节）、模版与主题、版式（设版式和文字）、画面（`check_scene` 检查自己写的 `Scene.tsx` 并返回审计和关键帧、`render_chapter` 按版式或定制源码出画面、改画面文字、确认版本）、时间轴与叠加轨（停留/转场、背景音乐、字幕样式、`list_overlays` / `set_overlays`）、配音（付费，见下）、内容审核、导出与任务等待、免费热点源。
- 连接：个人中心「连接 Agent」创建令牌，复制给出的命令（`codex mcp add …` / `agy mcp add …` / `claude mcp add …`）。令牌只能用一份白名单里的接口：读取、免费编辑、本机渲染和导出；服务端花钱的接口（配音、Agent、内容模型、付费检索）一律不可达。
- 付费操作经确认：Agent 调用 `request_voice` 只会生成一条带估价的确认，网页顶部出现「Agent 请求：为第 x 章配音，约 ¥…」，你点确认后 Agent 再 `run_confirmed` 执行一次（30 分钟内有效）。创建令牌时勾选「允许它自己确认付费操作」后，由 Agent 客户端自己的工具确认来把关。
- 网页里的项目页（`/p/:id`）就是用同一套工具：左边 Agent，右边编辑，见下一节。

### 🤖 Scene Agent：分镜稿 + skill → 视频

```
口播 + 实测 cue ─▶ Agent 循环（写 Scene.tsx → 自动类型检查 / 渲染 / 审计 → 修改 → finish）─▶ 客观关卡 ─▶ 配音 + 字幕出片
```

- **原生工具调用**：代码只通过 `write_file` / `edit_file` 交付，不把源码塞进 JSON；参数错误、截断都回给模型自行修正。
- **每次修改自动检查**：类型检查、关键帧渲染、几何审计（文字重叠、越出字幕安全区）、卡片互相遮挡、像素级空白帧检测，结果带文字内容与坐标交还模型。
- **画面跟随配音**：画面按 `timing.cues`（第几句）安排动画而不是写死帧号；收尾时还要在另一套时间轴（每句 ±30%）上重新通过检查。这样的画面在重新配音、换音色、重算时间轴后不用重新生成，系统自动按新配音免费重渲染，确认保留。
- **客观关卡**：编译、可渲染、无 high 级问题（含空白帧）；模型自评只作记录。达标后未收尾时，框架回退到最后一个达标版本并标记为 `harness`。
- **skill**（`packages/scene-agent/skill/`）：`scene-contract` 场景约定、`motion` 动效设计、`kit` 组件库用法、`craft` 工艺规则、`patterns` 按内容类型（问题、机制、对比、列举、总结）的画面套路、`examples` 从通过的画面提炼的示例、`visual-review` 看图模型的自查清单；只用分镜稿中的事实。
- **画面组件库**（`packages/scene-kit/kit.tsx`）：画面可 `import … from './kit'` 的预制部件（方框、自绘箭头、文档、叉/勾、增长柱、计数、聚光、镜头推进与时间工具），带几何审查标记与主题色。部件只接收 0–1 的进度，时间仍由画面按 `timing.cues` 决定。每次运行把组件库冻结到工作区 `scene/kit.tsx`，通过的版本连同副本一起发布（`kit.txt`），导出、换主题、重新配音后的重渲染都用这份。
- **模型适配层**：OpenAI 兼容（DeepSeek / Qwen / Kimi / GLM / GPT）与 Claude 官方 SDK，`packages/scene-agent/models.json` 切换。默认 `deepseek-flash-thinking`（思考 effort low）。
- **实测**：RAG 课程 8/8 章通过、由模型自行收尾。2026-11-09 加入 motion / examples / kit 后复测：仍 8/8，画面在 8 章中 5 章更好、其余持平（用满字幕以上的画面、逐句出现与变暗、把问题画成过程）；写初稿前的 skill 改为一次读完后，轮数最多的 4 章由 52 轮降到 18 轮（每章 4–5 轮），输入 token 降 62%，画面不变差。逐次记录见 [`packages/scene-agent/eval/runs.md`](packages/scene-agent/eval/runs.md)。

### 🖥️ 工作台（`/courses/:id`）

每章顶部只有一个「下一步」按钮（配音 → 对齐 → 生成视频 → 确认 → 下一章 / 导出；这一章有版式时，「生成视频」变成「按版式出画面（免费）」），其余操作在「更多操作」里。整个视频可以用「整片自动生成（付费）」一次确认、自动推进；生成好的章节用「连续审片」逐个确认（支持 `Space` 播放/暂停、`←/→` 进退 2 秒、`N` 暂停提意见、`Enter` 确认、`J/K` 切换、`Esc` 关闭）。每章的步骤：

1. **配音与对齐**：添加配音（付费，先显示参考价），再「实测对齐」得到每句的真实时间轴。
2. **生成视频**：点 **「Agent 生成视频（付费）」**，一次确认最多 25 轮模型调用；通过后直接生成本章 MP4 / SRT，未通过则停止并显示实际用掉的轮数，不自动重试。运行中页面显示实时进度（如「第 3 轮 · 检查发现 2 个需修正的问题」「画面已完成，正在渲染视频」）。看完视频后直接点击确认（Toast 提示）。

- **进度条**：选题页、文稿页和工作台用同一个进度条。工作台显示「选题 → 文稿 → 内容审核 → 配音 → 画面 → 导出」，每步显示状态，点击跳到对应位置（选题卡片、审核报告、待配音章节、连续审片、导出）；作品库卡片显示同样的小进度条。整片自动生成会按已完成章节估算剩余时间，跑完自动进入连续审片。作品库为空时可「用示例文稿创建一门课（免费）」。
- **整片进度与紧凑分栏布局**：顶部玻璃拟态进度栏集中展示确认进度条与主操作，批量生成收纳在「批量操作」浮层；左侧章节栏独立滚动且双向同步 URL `?scene=` 参数，展示各章状态色点与预计/实测秒数。
- **紧凑播放器与影院放大**：视频区采用「左紧凑播放器 + 右关键帧速览（开头/中段/结尾）」分栏布局，一屏尽览操作与状态；支持点击 **「放大观看」** 进入影院弹窗同步进度播放，关键帧均支持灯箱放大查看细节。
- **按意见修改（付费）**：对已通过检查的版本写下修改意见（如「第 2 段的流程图太小」），Agent 从这个版本的代码出发只改你指出的地方，仍需通过全部检查并由你确认；原版本保留，最多 25 轮。
- **批量生成**：「批量 Agent 生成 N 章（付费）」把已配音、尚无确认版本且不在运行中的章节一次排队，只确认一次（弹窗写明合计轮数上限）；每章结果仍需逐章观看确认。
- **完整视频导出与发布套件**：全部章节都有已确认的 Agent 视频后即可一键本机导出 MP4 + SRT；顶栏随时可打开 **「发布套件」** 弹窗一键生成并复制各平台标题、封面大字、简介、标签与置顶评论。
- **课程设置（弹窗）**：主题（蓝图、黑板、终端、纸刊、暖色发布会、瑞士蓝 + 自定义强调色）与项目独立音色统一在弹窗中配置；换主题免费，已确认章节无需重新生成。
- **重新配音**：已确认的章节可换音色或重新配音；跟随配音的画面（按第几句安排动画）保持确认，执行器按新配音免费重渲染，页面显示进度。
- **按时间点提意见**：视频暂停时点「在当前画面提意见」，自动填入该时刻口播并滚动聚焦到意见输入框，Agent 据此定位。
- **生成过程看画面**：Agent 运行时显示最新一轮渲染的关键帧（支持点击放大）。
- **费用**：确认弹窗与页头显示配音费用（按火山价格换算成元）和已用 token；DeepSeek 价格在 `.env` 配置 `DEEPSEEK_PRICE_*` 后才换算成元，不编造价格。
- **失败可操作 & 全局 Toast**：失败原因附带对应操作（检查模型配置、重新提交、刷新）；保存、确认、删除等操作配全局轻量 Toast 与撤销能力。
- **删除可撤销**：删除章节后 10 秒内可撤销。
- **自动刷新**：课程有变化时通过服务端事件流（SSE）刷新，低频轮询兜底。
- **课程列表**：支持整卡点击进入、骨架屏加载，卡片显示最近一个视频的关键帧（没有时用主题色卡）。
- **本机草稿恢复**：文稿（按选题分开）与项目音色的表单自动暂存；文稿草稿打开时自动恢复，作品库的「本机未保存草稿」能按选题打开。

### 🔒 账号与权限
- 注册 / 登录 / 退出 / 修改密码
- 课程按用户隔离，草稿按用户隔离
- 会话过期后原位续登，不丢失编辑内容
- **任务托盘**：顶栏显示本账号排队 / 进行中的配音、对齐、Agent、导出、换主题与拆解任务，结束时弹出提示（可点击查看），刚结束的任务保留 15 分钟（`GET /api/tasks`）
- **用量**：个人中心显示今天和本月的配音金额、文案与选题模型调用、Agent token；内容类模型调用逐次记录 token（`llm_usage` 表），配置 `DEEPSEEK_PRICE_*` 后换算成元，你自己的模型只计 token（`GET /api/usage`、`/api/usage/estimate`）
- **模型配置**：个人中心可保存自己的 OpenAI 兼容模型（Base URL、API Key、模型 ID，按账号加密保存，需在 `.env` 配置 `ACCOUNT_CREDENTIALS_KEY`），讲稿生成和 Agent 生成画面都会使用，费用由你的服务商收取；未配置时使用服务端 DeepSeek。每次调用前检查地址解析到公网（Fake-IP 代理需设 `LLM_FAKE_IP_CIDR`）；Agent 任务按提交时的模型执行，之后改配置会让排队中的任务停止

---

## 🚀 快速开始

### 前置依赖

- **Node.js 22+** 与 **npm**
- **ffmpeg / ffprobe**（配音转码与视频渲染需要）
- **Python 3.11+**（后端服务需要）

```bash
npm ci
```

---

### 路径 A：教学工作台（完整网页流程）

需要一个 PostgreSQL（`docker compose -f compose.postgres.yaml up -d`，开机或 Docker 重启后自动恢复）、一个火山 TOS 私有桶，以及两个配置文件（字段见 `.env.example`；程序自己读取，不需要 `source`）：

- `.env.local-services`：`DATABASE_URL`
- `.env`：DeepSeek / 火山 TTS 密钥，以及 TOS 的 `TOS_REGION`、`TOS_BUCKET`、`TOS_ACCESS_KEY`、`TOS_SECRET_KEY`（桶须私有、不加桶策略；AK/SK 建议用只授权该桶的 IAM 子用户）；可选配置 `TAVILY_API_KEY`（启用多平台热点检索与网页提取）与 `TIKHUB_API_KEY`（启用抖音 / 小红书实时互动数据）

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt   # 首次安装
npm run workbench          # 启动 API + 网页 + 任务执行器；Ctrl+C 一起停止
npm run workbench:status   # 只查看状态
```

拆解库转写口播需要 whisper.cpp（`brew install whisper-cpp`）和中文模型：`mkdir -p ~/.cache/aicreater/whisper && curl -L -o ~/.cache/aicreater/whisper/ggml-small.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin`（约 466MB，也可用 `WHISPER_MODEL` 指定路径）。

本机 8000 端口被其他服务占用时，用 `AICREATER_API_PORT=8010 npm run workbench` 换端口启动（网页代理会跟着改）；3000 被占用时用 `AICREATER_WEB_PORT=3100`（接口允许的网页来源会跟着改）。

浏览器访问 **http://127.0.0.1:3000** → 注册 / 登录 → 首页写一句想做的视频（或在「灵感」里定下选题）→ 项目页里和 Agent 对话。Agent 需要本机装好并登录 Codex CLI（`codex login`）或 Antigravity 的 `agy`（`agy login`）。

- **任务执行器**（`python -m services.runner`）每 2 秒向 PostgreSQL 领一个排队任务：workflow 队列跑配音、对齐和 Agent，render 队列跑完整视频导出和主题重渲染，每条队列同时只跑一个。它只会执行你在网页上确认过的任务，本身不产生费用。
- **启动时如果已有排队中的任务**（比如上次关机前提交的），`npm run workbench` 不会自动启动执行器，先在网页上看一下这些任务，再手动运行 `.venv/bin/python -m services.runner`。
- **Ctrl+C**：有任务正在执行时，API 和网页暂不停止；执行器会做完当前任务再退出，连按两次则中止当前任务（标为失败，不自动重试）。
- **改过 Python 后端代码**：Ctrl+C 后重新运行 `npm run workbench`。执行器也必须重启，否则仍按旧代码领任务。

---

### 路径 B：Scene Agent 命令行（单章评测）

```bash
# 预演：只打印模型与预算，不调用模型
npm run scene-agent -- run packages/scene-agent/eval/cases/rag-ch4/brief.json \
  --cues=packages/scene-agent/eval/cases/rag-ch4/cues.json

# 真正运行：必须显式加 --confirm-paid（DeepSeek 计费；默认最多 25 轮）
npm run scene-agent -- run <brief.json> --cues=<cues.json> --confirm-paid [--model=deepseek-flash] [--max-turns=15]
```

加 `--theme=<id>` 让关键帧按某个主题渲染（默认 blueprint）。用已确认的源码预览各主题效果（本机渲染、不调用模型）：`npx tsx scripts/theme-preview.ts <导出任务输入.json> <输出目录> --themes=paper-press,chalk-garden`。

每次运行写入 `output/scene-agent/<id>-<model>-<时间>/`：`scene/Scene.tsx`、`stills/`、`checkpoints/`（达标版本）、`transcript.jsonl`（每轮请求与工具结果）、`result.json`。命令行只产出画面和关键帧；带配音的视频在工作台生成。密钥读取项目 `.env` 中的 `DEEPSEEK_API_KEY`（Claude 用 `ANTHROPIC_API_KEY`）。

工作台的「Agent 生成视频」由执行器的 workflow 队列执行，单个任务通常几分钟，租约上限 30 分钟；完整视频导出和主题重渲染走 render 队列。

---

### 运行测试

```bash
npm test                 # 网页与各 package 的 TypeScript 测试
npm run typecheck
npm run test:workflow    # Python 后端测试（未设置 TEST_DATABASE_URL 时，依赖数据库的用例会跳过）
.venv/bin/python services/tests/run_project_tests.py services.tests.test_api …   # 在一次性 Docker PostgreSQL 中跑指定模块（结束后连同数据卷删除）
npm run e2e              # 浏览器检查（先 npm run workbench）；npm run e2e -- topic-flow 只跑名字里含 topic-flow 的组
```

浏览器检查在 `apps/web/e2e/`：登录一次后按顺序跑各组（选题流程、热点墙、文稿页、工作台、拆解与我的选题、任务与用量、模版与版式、Agent 工作室与多轨时间轴），付费调用一律用模拟数据（`mockPaid`），发出未模拟的付费请求或页面报错即判失败。可选环境变量：`E2E_BASE_URL`、`E2E_CHROME`（Chrome / Chromium 可执行文件）、`E2E_ACCOUNT`（测试账号 JSON，默认 `~/.config/aicreater/e2e-account.json`）、`E2E_SHOTS`（截图目录）。

代码结构上的几条约定：
- 后端路由按领域分文件：`services/api/app.py`（应用与课程）、`manuscripts.py`（文稿）、`studio.py`（选题与拆解）、`templates.py`（模版）、`review.py`（内容审核）、`activity.py`（任务、用量）、`visual.py`（画面），共用 `common.py`；服务商错误和无效输入由应用统一回答。
- 内容模型调用都经过 `services/workflow/llm_client.py`（请求、错误映射、用量记录只写一次）；拆解和发散的后台队列共用 `services/studio/queue.py`。
- 课程资源（项目、章节、任务）按路径检查归属，其他领域在各自服务里用 `services/projects/ownership.owns()`。
- 前后端共用的数据限制（爆款公式、参考简报）在 `packages/contracts/limits.json`；样式按区域拆在 `apps/web/app/styles/`，按编号顺序引入。

数据库用例的夹具用 ffmpeg 现场生成短音频与字级时间，不依赖本机文件。

---

## 🏗️ 系统架构

```
┌──────────────────────────────────────────────────────────────────┐
│ 浏览器（Next.js · 纯暗房工作台）                                   │
│  / 启动台 · /courses 作品库 · /studio 灵感 · /templates 模版       │
│  /p/:id Agent 工作室（对话 + Remotion 实时预览 + 6 轨时间轴）       │
└───────────────────────────────┬──────────────────────────────────┘
                                │ HTTP
┌───────────────────────────────▼──────────────────────────────────┐
│ Python API（FastAPI）                                             │
│  账号 · 项目 · 文稿生成 · 配音 / 对齐 · 费用参考 ·                  │
│  视觉任务（agent / export / restyle）· 事件流 · 文件下载           │
└──────┬───────────────────┬───────────────────────┬───────────────┘
       │                   │                       │
  PostgreSQL                                    火山 TOS
  项目 · 章节 ·                               音频 · 视频 · 导出
  jobs（统一租约）
       │ 任务执行器 services.runner：每条队列一个进程，空闲时每 2 秒领任务
       │      ┌──────────────────────────┐
       │      ▼                          ▼
  ┌────┴──────────────────────┐ ┌──────────────────────────────┐
  │ workflow 队列               │ │ render 队列                   │
  │ · 火山 TTS 配音 + 实测对齐   │ │ · 完整视频导出 · 主题重渲染       │
  │ · Scene Agent（每章一个任务）│ │                              │
  └────┬──────────────────────┘ └──────────────┬───────────────┘
       │ tsx scripts/scene-agent-job.ts          │ scene-agent-course-job.ts
       ▼                                         ▼
  ┌───────────────────────────────────────────┐  │
  │ Scene Agent 循环（packages/scene-agent）    │  │
  │  模型适配层 ──▶ DeepSeek / Claude …         │  │
  │  工具：读写 Scene.tsx · skill · 时间轴 ·     │  │
  │        类型检查 · 关键帧渲染 · 审计 · finish │  │
  │  关卡：约定 · 编译 · 渲染 · 无 high 问题     │  │
  └───────────────────┬───────────────────────┘  │
                      ▼                          ▼
  ┌──────────────────────────────────────────────────────────────┐
  │ Remotion 渲染（本机）：Agent 场景 + 配音 + 字幕                   │
  │  → output/visual-workbench/<任务>/ 1080P / 30FPS MP4 + SRT     │
  │  → 发布后上传火山 TOS（按内容哈希寻址）                          │
  └──────────────────────────────────────────────────────────────┘
```

配音、对齐、Agent 与导出任务都在同一张 `jobs` 表里，由 `services/projects/leases.py` 统一领取与续租：租约时限按类型设定（配音与对齐 15 分钟，Agent 与导出 30 分钟，超时由执行器回收），运行中靠心跳续租，每条队列（workflow / render）同时只运行一个任务；取消运行中的 Agent 任务时，执行器在下一次心跳停止。付费任务（配音、Agent）只在用户确认后入队；Agent 未通过检查时停止并保留运行记录，不自动重试。

媒体以火山 TOS 私有桶为主副本，经 S3 兼容端点访问，不开放公共链接，下载都经过 API 校验哈希。配音音频、Agent 视频（源码、MP4、字幕、审查帧）与完整视频导出都存入 TOS；本机目录只是渲染缓存，缺失时下载或导出会自动从 TOS 取回。Agent 视频上传失败时任务仍会发布、付费结果不丢，页面提示「尚未备份到 TOS」，执行器每 10 分钟自动补传；也可手动运行 `python -m services.projects.sync_storage`（可重复执行）。

---

## 📂 目录结构

```
apps/
  web/                     Next.js 纯暗房工作台（前端）：app/（页面；p/ 项目页含 AgentModelPicker 级联选择器、ChatMarkdown、RemotionPreview、TimelineEditor、CanvasOverlayStage、OverlayInspector；workbench/ 经典工作台子组件；studio/ 选题页；templates/ 模版库；styles/ 含 24-darkroom.css 纯暗房样式系统）、lib/（timeline.ts 时间轴与关键帧、agent-events.ts、数据校验）、tests/、e2e/（浏览器检查）
  renderer/public/         本机媒体缓存：配音音频（generated/），火山 TOS 为主副本

output/visual-workbench/   本机渲染缓存：每个 Agent / 导出任务一个目录，发布的文件同时存入 TOS

packages/
  scene-agent/             Scene Agent：模型适配层、工具、循环与关卡、skill、评测用例、渲染
  custom-scenes/           场景源码约定、cue 解析、类型检查、几何审计、overlays.ts 叠加层与关键帧补间、字幕与完整视频渲染宿主
  scene-themes/            课程主题：主题 JSON、可读性校验（对比度、字体已打包）、注册表
  scene-kit/               画面组件库 kit.tsx：画面可 import './kit' 的预制部件与分拍、排字工具，按版本冻结
  scene-layouts/           版式：layouts/<id>.tsx（参数化画面）+ <id>.json（字段），src/ 读写画面里的 content
  agent-skills/            给 Agent 读的 skill：做视频的顺序、分镜稿写法（模版与版式说明在会话开始时生成）
  video-templates/         内置模版：<id>/template.json（结构、版式、主题、节奏、示例文字）与 preview/ 示例画面
  content-skills/          内容 skill：选题、文案与审核的方法（SKILL.md），可替换、可升级、可改编开源 skill；来源与许可证见 NOTICE.md
  contracts/               前后端共用的数据限制（limits.json：爆款公式、参考简报）

services/
  mcp/                     MCP 服务（stdio）：Agent 用的工具，经 HTTP API 操作项目
  agent/                   Agent 会话：Codex（codex exec）与 Antigravity（ACP）适配、事件持久化、项目工作目录与 MEMORY.md / CONTEXT.md 长期记忆；fixtures/ 是录下的真实输出
  api/                     FastAPI 后端：app.py（应用与课程）、agent.py（Agent 会话/SSE/记忆）、agent_access.py（令牌与付费确认）、manuscripts.py（文稿）、studio.py（选题与拆解）、templates.py（模版）、review.py（内容审核）、activity.py（任务与用量）、visual.py（画面/背景音乐/叠加素材）、accounts.py、common.py
  accounts/                用户注册、认证与会话、访问令牌（tokens.py）、付费确认（confirmations.py）
  projects/                项目、配音/对齐任务、统一任务表与租约（leases.py）、费用参考、TOS 存储（storage.py）与补传命令（sync_storage.py）
  visual/                  Agent / 版式 / 改字任务、完整视频导出与主题重渲染、章节编辑及执行逻辑；layouts.py（版式字段校验）、layout_fill.py（按版式填写）
  studio/                  选题：模版（templates.py）、热点墙（hotwall.py）、灵感篮 / 发散 / 已定选题（chosen.py）、每日选题（topics.py）、对标拆解（breakdowns.py、media.py）、后台队列（queue.py）
  workflow/                文稿生成/润色/钩子/审稿/长文转脚本/发布套件、内容审核（review.py）、模型客户端（llm_client.py）与用量记录、文章与视频提取、社交数据适配、配音与本地对齐
  contracts.py             读取 packages/contracts/limits.json
  runner.py                任务执行器：按队列向 PostgreSQL 领任务并执行
  config.py                读取 .env 与 .env.local-services
  tts/                     火山 TTS 2.0 配音与字级时间戳
  chapters.py              章节数据结构：口播、配音音频、时长与实测字幕的校验和计时
  workbench.py             `npm run workbench` 的 API + 网页启动器

scripts/                   Scene Agent 命令行与任务入口（Agent、版式 / 改字、完整视频渲染）、版式检查与模版预览、主题预览、配音音频校验、本机回环
docs/                      Scene Agent 设计、本地运维、依赖许可、界面预览截图（images/），及仍在使用的功能的设计记录
```

---

## 📚 文档索引

| 文档 | 说明 |
|:---|:---|
| [Scene Agent 设计](docs/superpowers/plans/2026-10-30-scene-agent-loop-design.md) | 适配层、工具接口、关卡与反馈划分、里程碑 |
| [更新日志](CHANGELOG.md) | 每次更新的时间与内容 |
| [Scene Agent 运行记录](packages/scene-agent/eval/runs.md) | 每次真实模型运行的结果、用量与问题 |
| [本地运维](docs/local-operations.md) | 工作台启停、任务执行器、火山 TOS 配置 |
| [依赖许可](docs/dependency-license-review.md) | 第三方依赖许可审查 |
| [Agent 工作室](docs/superpowers/specs/2026-12-14-agent-studio-design.md) | 左边 Agent 对话、右边编辑，MCP 为核心；[开发计划](docs/superpowers/plans/2026-12-14-agent-studio.md)（第一期 MCP 与令牌已完成） |
| [模版、编辑、复刻与 MCP](docs/superpowers/specs/2026-12-14-templates-editing-recreate-mcp-design.md) | 四期设计与[开发计划](docs/superpowers/plans/2026-12-14-templates-editing-recreate-mcp.md)（第一期模版与版式已完成） |
| [设计记录](docs/superpowers/) | 账号、配音、对齐、存储、费用参考等功能的实现计划与设计 |

---

## 🛠️ 技术栈

| 层级 | 技术选型 |
|:---|:---|
| **前端框架** | Next.js 16 · React 19 · TypeScript |
| **视频引擎** | Remotion 4.0（含 `@remotion/player` 实时预览）· FFmpeg |
| **后端服务** | Python · FastAPI · 任务执行器（PostgreSQL 租约）· MCP Server（stdio） |
| **AI 模型** | 本机 Codex CLI / Antigravity ACP（项目页对话）；DeepSeek API / Claude 等（文稿、Scene Agent） |
| **语音合成** | 火山引擎 TTS 2.0（字级时间戳） |
| **数据库** | PostgreSQL（revision 乐观锁 · 统一任务表） |
| **对象存储** | 火山 TOS（S3 兼容端点）：配音音频、Agent 视频与完整视频导出 |

---

## ⚠️ 当前状态与边界

- 本项目为**个人使用**；Remotion 4.0.534 符合个人免费资格
- 文稿生成、Scene Agent 与配音会调用 DeepSeek 与火山引擎 API，**会产生费用**
- Scene Agent 每轮都是一次付费模型调用；命令行须 `--confirm-paid`，工作台须逐次确认轮数上限
- Agent 生成的场景代码在本机渲染，有源码约定检查，但**不是安全沙箱**
- 工作台「Agent 生成视频」已在真实浏览器端到端跑通：确认弹窗与取消、失败路径（无效 Key，未计费）、成功出片（第 7 章，5 轮约 3.6 分钟，页面内可播放 MP4 并下载 SRT），以及在测试账号的课程副本中逐章生成、确认并导出完整视频（8/8 章，266 秒）
- 整片自动生成已在真实付费运行中自动配音并生成 2 章；重新配音后的自动重渲染也已实测。生成中的实时关键帧只有单元与数据库测试，尚未在真实付费运行中观察
- 通过检查不等于画面好看，所有结果仍需人工观看确认
- 只用旧流程做过画面的课程，需要先用 Agent 逐章重新生成并确认，才能再导出完整视频
- 本地渲染与缓存对齐不产生额外 API 费用；火山 TOS 按存储量与下载流量计费
- 字体使用 `@fontsource/noto-sans-sc`（OFL 许可）
