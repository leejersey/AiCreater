# 风格库：主题与动效升级、爆款复刻、审美检查（设计，2026-12-15）

## 背景

两支真实验收视频（12-15）说明：Agent 能做出「干净、不出错」的画面，但做不出有风格的画面。原因不在 Agent 的自由度，在素材库：

- 组件库（`packages/scene-kit/kit.tsx`，约 20 个部件）只有方框、箭头、勾叉、柱子、卡片、终端、时间线这类静态图形，动画只有淡入、逐条出现、划线、打勾。
- 主题（`scene-theme:1`）只有配色、4 种字体、圆角和 4 种背景装饰（none / grid / grain / scanlines），换主题只是换皮，版式和节奏不变。
- 关卡只查「不出错」（越界、重叠、空白帧、时间轴），不判断好不好看。
- Agent 没有审美参照，最后都会回到最稳妥的卡片排版。

目标：让风格可以**不断积累**。每复刻一支爆款，就拆出视觉主题、动效语言和结构，存进全员共享的库；之后任何视频都可以用。

已确认（12-15）：
- openmotion 按 C 方案：借鉴它的 Motion.md / DESIGN.md 写法和复刻、视频转模版的流程，在我们的 Remotion 上自己实现；不嵌入、不运行它的代码。
- 看帧分析用本机 **Codex**（走用户自己的账号额度，本项目不计费）。
- 顺序：① 主题与动效打地基 → ② 复刻第一版 → ③ 审美检查。

不做：嵌入 Hyperframes / openmotion 程序；在画面里用图片、视频素材（场景约定仍禁止 `img` / `video`，背景质感用程序生成的 SVG）；逐帧一致的复刻。

---

## 1. 地基：主题 v2 与动效部件

### 1.1 主题 v2（`scene-theme:2`）

v1 文件照常读取（缺的字段取默认值），新主题按 v2 写。新增的都是**有限的枚举和数值**，校验后才能用，不能写任意 CSS：

| 字段 | 内容 | 例子 |
|---|---|---|
| `background` | 取代 `decoration`：`kind`（solid / gradient / grid / dots / grain / scanlines / glow / paper / noise-gradient）+ 最多 3 个颜色 + `intensity`（0–1）+ `drift`（背景是否缓慢流动） | 霓虹：深紫渐变 + 光斑缓慢漂移 |
| `surface` | 卡片样式：`kind`（flat / outline / shadow / glass / paper / none）+ `borderWidth` | 杂志风：无卡片，靠排版分区 |
| `type` | 标题字重、标题字号比例（0.8–1.6）、字距、是否全大写（英文） | 冲击风：标题 1.5 倍、字重 900 |
| `motion` | `pace`（calm / normal / snappy）、`easing`（smooth / spring / sharp）、`entrance`（fade / rise / scale / mask / type / blur）、`emphasis`（glow / underline / pop / marker / shake）、`transition`（crossfade / slide / wipe / zoom / cut） | 快节奏：snappy + spring + scale + pop |

**关键点：组件库读主题的 `motion` 和 `surface`。** 版式和 Agent 写的画面不再自己写死「淡入」，而是调用 `enter(frame, cue, theme)`、`<Surface>`、`<Background>`。这样同一个版式换一个主题，入场方式、卡片质感、节奏都会跟着变，主题才不只是换色。

字体：现在只有 4 种（Noto Sans SC、Noto Serif SC、霞鹜文楷、JetBrains Mono）。计划补 4–6 种 OFL 授权的中文字体（候选：站酷快乐体、站酷庆科黄油体、马善政楷书、Noto Sans SC 700/900 粗体，以及有 @fontsource 包的得意黑类字体），装之前逐个核实许可证和包是否存在。导出和实时预览共用同一份字体清单，现有的字体测试照常覆盖。

### 1.2 动效部件（约 12 个，加进 `kit.tsx`）

全部由帧驱动、结果确定（不用 `Math.random`、不读时间），按 `timing.cues` 对拍，并读主题的 `motion`：

| 部件 | 作用 |
|---|---|
| `TypeOn` | 逐字 / 逐词出现，可带光标 |
| `MaskReveal` | 遮罩揭示（左右、上下、圆形） |
| `KineticTitle` | 大字冲击：缩放、模糊落定、轻微回弹 |
| `Marker` | 荧光笔划过 / 下划线扫过某几个字 |
| `RollingNumber` | 数字滚动（取代只淡入的 `Counter` 用法，`Counter` 保留） |
| `CameraMove` | 按关键帧推拉平移（在现有 `Camera` 上加关键帧） |
| `Background` | 主题背景，含缓慢流动（渐变漂移、光斑、网格平移、噪点） |
| `Surface` | 按主题的卡片样式画容器 |
| `Stagger` | 一组元素按节拍错开入场 |
| `Wipe` / `Pop` / `Shake` | 转场擦除、弹出强调、抖动强调 |
| `Glow` | 呼吸光晕强调 |
| `SplitSlide` | 分屏滑入对比 |

另外加 `enter(frame, cue, theme)` 和 `emphasize(...)` 两个函数：按主题 `motion` 返回位移、缩放、透明度、模糊值，部件和版式都用它。

每个部件都要做三件事：在 `skills/scene-craft/kit.md` 写用法和示例；在 `/templates` 的新「动效」标签下给一张本机渲染的示例图（免费）；在 scene-kit 测试里用固定帧断言输出。

### 1.3 版式与主题升级

- 17 个版式改用 `enter` / `Surface` / `Background`，文字内容和字段不变（已有的版式计划不受影响）。
- 6 个主题升级到 v2，各自补上背景、卡片、动效设定，让它们之间的差别不止配色。
- 新增 3–4 个风格跨度大的主题，作为示范：霓虹（深色、光斑、snappy）、杂志（浅色、无卡片、大标题衬线）、极简白（大留白、细线、calm）、手账（纸纹、手写体、marker 强调）。
- 每个主题 × 若干版式的示例图本机渲染（免费），放进 `/templates`。

### 1.4 主题入库

新表 `scene_themes`（全员共享，记录创建者）：复刻得到的主题存在这里，`services/themes.py` 先查内置文件、再查这张表。视频用到的主题仍在任务里冻结成副本（现有机制），删掉库里的主题不影响已经做好的视频。只有创建者能删。

---

## 2. 复刻第一版：参考视频 → 风格说明 + 主题 + 模版 + 样片

### 2.1 入口与输入

- 入口：`/templates` 的「复刻爆款」，以及对标拆解卡上的「复刻这支视频」。
- 输入：上传视频（≤5 分钟、≤200MB，沿用拆解的上传和保存期限），或选拆解库里已有的视频。只复刻风格和结构，页面明确提示不搬运原片的文案、人物和素材。

### 2.2 复刻就是一个项目

复刻做成一个**带标记的项目**（`config.recreation = {breakdown_id, status}`），直接复用现成的东西：项目页、Codex 会话、工作目录、`check_scene`、免费渲染、实时预览、MCP。章节就是挑出来的代表镜头，按估算时长出画面，不需要配音。

### 2.3 流程

1. **切镜头、抽帧（本地，免费）**：沿用 `services/studio/media.py` 的镜头切换检测，每个镜头取开头、中间、结尾 3 张，入场的前 1 秒再密取 4–6 张，用来看动画。再拼一张逐镜头的缩略图总表。全部放进工作目录 `reference/`。
2. **Codex 看帧（用户的 Codex 额度）**：项目页左侧自动开一个 Codex 会话，按新 skill `recreate.md` 工作：
   - 写 `style.md`：参照 Motion.md / DESIGN.md，分「视觉」和「动效」两部分写；
   - 写 `theme.json`（v2），用新工具 `check_theme` 检查格式和可读性对比度；
   - 写 `shots.json`：镜头表，包括时间、作用（钩子 / 论证 / 收尾…）、画面类型、动效、文字密度、对应版式；
   - 挑 2–3 个代表镜头，写 `scenes/chapter-N.tsx`，`check_scene` 检查到通过。
3. **对比（免费）**：新工具 `compare_reference(chapter)` 把参考帧和复刻帧在相同相对时刻左右拼图，Codex 看图后自己修，最多改 3 轮。页面右侧新增「参考对比」标签，显示同样的拼图。
4. **存进库**（人确认）：
   - 主题 → `scene_themes`；
   - 结构 → 模版（`video_templates`，含版式、主题、节奏和动效说明）；
   - 代表镜头的画面源码 → 「镜头样例」，挂在模版下，文字替换成占位。Agent 做别的视频时可以在 `skills/library/` 里读到这些样例并照着改。**动画就是这样积累的。**
   - 好用的手法以后由人整理进组件库，变成正式部件。

### 2.4 边界

- 字体映射到已安装的授权字体，不用原片的商用字体；颜色只能落在主题允许的字段里。
- 文字一律重写或用占位，不存原片文案；参考视频按拆解的保存期限删除，帧和风格说明保留。
- Codex 只能看静态帧，动画是从密取的帧序列推断的，不保证完全一致。对比时差得多就如实标出来。
- 本机没装或没登录 Codex 时，复刻入口提示先登录，不回退到付费的看图模型。

---

## 3. 审美检查

两部分，都不拦截发布，只给提示和分数：

1. **自动指标（免费，加进现有检查结果）**：留白比例、元素数量、每帧文字密度、颜色数量、动画量（相邻帧差）、节奏（入场间隔）。和模版的参考值相比，偏离太多就提示，例如「这一章 70% 的时间画面不动」「文字占画面 45%，参考值约 20%」。
2. **Codex 对照打分**：出画面后，skill 要求 Codex 把关键帧和参考放在一起看。参考是模版的样例图，没有模版时用主题的示例图。按「层次、留白、对比、动效节奏、与参考的一致性」五项打分，低于标准就改，最多 2 轮，分数和理由写进对话。

---

## 4. 接口与工具（新增）

- 接口：`POST /api/recreations`（上传或选拆解 → 建复刻项目并切帧）、`GET/POST /api/themes/library`、`DELETE /api/themes/library/:id`（只限创建者）、`GET /api/projects/:id/reference/compare?chapter=`。
- MCP：`check_theme`、`save_theme`、`compare_reference`、`save_recreation`（主题 + 模版 + 镜头样例），以及 `list_scene_examples`（读库里的镜头样例）。
- 表：`scene_themes`；`video_templates` 增加 `examples`（镜头样例源码，占位文字）。

## 5. 风险

- **动效部件的质量决定上限**：第 1 期是实打实的开发量，需要逐个看渲染效果调整。
- **Codex 的看图能力**：配色、排版判断可靠；动画是从帧推断的，会有偏差。第一版目标是「看起来是一个路子」。
- **字体许可**：新字体逐个核实，不确定的不装。
- **审美打分会有主观偏差**：只做提示，不拦截。
