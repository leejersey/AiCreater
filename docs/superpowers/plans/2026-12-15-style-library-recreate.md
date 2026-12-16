# 计划：风格库（主题与动效、复刻、审美检查）

设计见 `docs/superpowers/specs/2026-12-15-style-library-recreate-design.md`。每一期结束：全部测试、CHANGELOG（带 HH:MM）、README 同步、提交；用户说「推送」再推送。真实调用 Codex 前先说明会用用户的额度。

## 第一期：主题 v2 与动效部件（免费，不调用模型）
- [x] 1. 主题 v2 格式：`background` / `surface` / `type` / `motion` 字段、校验与默认值；v1 文件照常读取；TS 与 Python 两侧的读取与测试。
- [x] 2. 字体：核实候选 OFL 中文字体的许可证与 @fontsource 包，装 4–6 种；导出与实时预览共用字体清单，字体测试覆盖。
- [x] 3. 组件库：`enter` / `emphasize`，`Background`、`Surface`，以及 `TypeOn`、`MaskReveal`、`KineticTitle`、`Marker`、`RollingNumber`、`CameraMove`、`Stagger`、`Wipe`、`Pop`、`Shake`、`Glow`、`SplitSlide`；固定帧测试，结果确定。
- [x] 4. `skills/scene-craft/kit.md` 写每个部件的用法与示例；场景约定说明里加「入场与强调用 `enter` / `emphasize`，读主题」。
- [x] 5. 17 个版式改用 `enter` / `Surface` / `Background`，字段不变；现有版式测试与关卡全部通过。
- [x] 6. 6 个主题升级到 v2；新增霓虹、杂志、极简白、手账 3–4 个主题；可读性检查通过。
- [x] 7. 实时预览沙箱与导出都用新的组件库和主题（沙箱运行时重新打包）。
- [x] 8. `/templates` 新增「动效」与主题示例图（本机渲染）；首页、属性栏的主题色块随新主题出现。
- [x] 9. 测试：TS、Python、数据库、浏览器检查；用同一个版式在几个主题下渲染，并排截图核对差异。

### 第一期进度说明（2026-12-15）
- 字体装了 5 种（得意黑、站酷庆科黄油体、站酷快乐体、马善政楷书、站酷小薇，均 OFL-1.1）加思源黑体 700/900；字体表放在 `packages/scene-themes/fonts.json`，TS 与 Python 共用。
- 新增 4 个主题：霓虹、杂志、极简白、手账（共 10 个）。v1 主题文件照常读取，并保持原来的样子。
- 「动效」示例用默认主题渲染成 2 秒循环（`scripts/style-gallery.ts`），主题示例图同样由它生成；`scripts/style-preview.ts` 把多个版式按主题拼成对照图。
- 编辑器里的转场「交叠」改叫「按主题（X）」：不是硬切时，用主题自己的转场。

## 第二期：复刻第一版（Codex，用户额度；本项目不计费）
- [x] 10. 表 `scene_themes`（共享、记录创建者、只限创建者删除）；`services/themes.py` 先查内置再查库；接口 `/api/themes/library*`；主题色块包含库里的主题。
- [x] 11. `POST /api/recreations`：上传或选拆解 → 建带 `config.recreation` 的项目，切镜头、抽帧（每镜头 3 张 + 入场密取）、拼缩略图总表，放进工作目录 `reference/`。
- [x] 12. skill `recreate.md`（参照 openmotion 的复刻和视频转模版流程重写）与 `style.md` 写法（视觉 / 动效两部分）。
- [x] 13. MCP：`check_theme`、`compare_reference`（同相对时刻左右拼图）、`save_theme`、`save_recreation`（主题 + 模版 + 镜头样例，文字换占位）、`list_scene_examples`。
- [x] 14. `video_templates.examples` 存镜头样例；Agent 工作目录 `skills/library/` 同步镜头样例。
- [x] 15. 页面：`/templates`「复刻爆款」入口与拆解卡「复刻这支视频」；项目页右侧「参考对比」标签；「存进库」确认。没装或没登录 Codex 时给出提示。
- [x] 16. 测试（模拟 Codex 事件流，已完成：数据库 3 项、浏览器 11 项），然后真实验收（2026-12-16 完成，见 CHANGELOG）：用一支参考视频复刻，存进库，再用新主题和模版做一支新视频。

### 第二期进度说明（2026-12-16）
- 模版也改成全员共享（与视频一致）：模版页分「我的模版」「大家的模版」，只有创建者能删除；主题库同样只限创建者删除。
- 复刻项目的主题草稿 id 为 `draft-<项目>`，只在本项目里用；存进库后变成 `lib-<随机>`，所有视频的主题色块里都能选。
- MCP 新增 `get_reference`、`check_theme`、`compare_reference`、`propose_recreation`、`list_scene_examples`（共 40 个）；Agent 不能自己存进库。
- 真实验收已完成（2026-12-16）：一支 3 分 33 秒的技术讲解视频复刻成主题「暖纸红签」和模版「从方案对照到机制拆解」，再用它们做了一支新题目的 3 章画面。

## 第三期：审美检查
- [x] 17. 自动指标：留白比例、元素数量、文字密度、颜色数、动画量、入场节奏，写进检查结果；和模版参考值比较后给出提示。
- [x] 18. skill 增加 Codex 对照打分（五项、低于标准最多改 2 轮），分数写进对话。
- [x] 19. 测试与一次真实对比（2026-12-16 完成，见 CHANGELOG）。

### 第三期进度说明（2026-12-16）
- 指标算在画面检查的关键帧上：墨量（浅色卡片也算内容）、文字框占比、元素数、主要颜色数、「整句话画面没变」的句子比例；参考的数字在复刻存模版时一起存下（`look`），复刻项目则直接量自己的参考镜头。
- 阈值用这次验收的画面校准过：做得好的 6 章没有提示，故意做差的画面报「画面偏空」「画面经常不动」。
- `check_scene` 另返回 reference_image（复刻参考总览或主题示例图），Agent 按 video-workflow skill 的五项打分。
