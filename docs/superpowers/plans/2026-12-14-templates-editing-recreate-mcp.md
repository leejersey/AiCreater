# 模版、编辑、复刻与 MCP（开发计划，2026-12-14）

> 2026-12-14：第二至第四期由 `2026-12-14-agent-studio.md` 取代（左边 Agent、右边编辑；MCP 提前为核心）。下面保留原文作记录。

设计见 `docs/superpowers/specs/2026-12-14-templates-editing-recreate-mcp-design.md`。按 模版 → 编辑 → 复刻 → MCP 分四期，每期测试通过后提交并记 CHANGELOG。付费调用只在用户说「开始」后做验收。

进度：第一期完成并通过付费验收（2026-12-14：模版建课 → 按版式填写 → 配音并按版式生成 → 改字 → 导出；Python 单元 295、数据库 72、TS 257、浏览器 78 项全部通过，未发出付费请求）。第一期与原计划的差别：文字放在 `const content` 字面量里而不是 props（见设计 §0 实现说明）；第 10 项里的章节 `layout / content` 实际存在课程的版式计划（`config.layout_plan`）和各版本任务里；第 16 项的前半（Agent 画面的文字放进 content）已提前写进 `scene-contract` 与 `kit` skill。

## 第一期：版式与模版
- [x] 1. 场景契约加 `content`：`Scene` 接收 `content` 属性；typecheck、几何检查、拼接 `WorkbenchVideo` 传入 `content`；旧画面没有 `content` 时照常渲染。
- [x] 2. `packages/scene-layouts/`：版式的公共框架（字段 Schema、字数上限、按 cues 排时间），以及首批 16 个版式，每个附 `layout.json`。
- [x] 3. 版式在全部 6 个主题下的渲染测试：几何检查，以及配音时长 ±30% 时的重定时。（实际：`scripts/layouts-check.ts`，可用 `--themes` 指定主题；本期跑了蓝图主题下 17 个版式 × 3 句 / 9 句，模版预览覆盖了全部 6 个主题。）
- [x] 4. `packages/video-templates/`：`TEMPLATE.md` 格式与解析（Python / TS 共用一份 Schema，放在 `packages/contracts/`），首批 12 套模版加示例内容。
- [x] 5. `npm run templates:preview`：本机渲染每套模版的静帧和约 15 秒样片（免费），产物不进 git，由 CI 或本机生成。（实际：`npx tsx scripts/templates-preview.ts`，只出静帧，提交进仓库；约 15 秒的样片未做。）
- [x] 6. 后端：`/api/templates`（内置模版加我的模版）、`video_templates` 表、「存为模版」（来自公式）。
- [x] 7. 新的内容 skill `layout-fill`：按版式 Schema 填字段（JSON 输出，校验失败时重试一次）。工作台新增「按模版出画面」任务（执行器处理，进任务托盘，付费确认带估价）。
- [x] 8. 前端：模版库页 `/templates`；选题卡和手填选题可以「选模版」（按讲法推荐 3 套）（实际：在模版库先选、定选题后自动套用，或在文稿页「选模版」，按讲法排序）；文稿页带模版写大纲，复用公式逻辑；工作台显示所用模版。
- [x] 9. 测试：Python（模版接口、填字段校验）、TS（版式渲染、模版解析）、e2e（选模版 → 文稿 → 建视频）。

## 第二期：轻编辑
- [ ] 10. 章节 `scene` 新增 `layout / content / hold_frames / transition / style`；项目 `config` 新增 `bgm / caption_style`。保存走现有 revision。
- [ ] 11. 拼接：停留（定格最后一帧）、开头空白、四种转场、背景音乐轨（音量、淡入淡出、口播时压低）、字幕样式。
- [ ] 12. 接口：`PATCH` 章节的字段 / 停留 / 转场 / 样式，调整章节顺序，项目级背景音乐和字幕样式；改字段不让配音失效，改顺序会重新计算 `from`。
- [ ] 13. 素材：上传图片（格式和大小校验，重新编码去掉元数据），组件库新增 `Media` 组件（只收素材 id），场景契约和检查放行 `Media`。
- [ ] 14. 内置背景音乐曲库（CC0，在 NOTICE 里登记）。
- [ ] 15. 前端「编辑」视图：章节时间线（拖动排序、停留、转场）、Remotion Player 预览、属性面板（按 Schema 生成表单，换版式时迁移字段）、背景音乐与字幕样式、本地撤销。
- [ ] 16. 定制画面的 `content`：Scene Agent 的提示词和 `scene-contract` 要求把文字放进 `content`（已完成）；检查器报告写在代码里的长段中文文字（提示，不阻断）（未做）。
- [ ] 17. 测试：Python（接口、revision 冲突）、TS（拼接帧数、转场、背景音乐）、e2e（改字段 → 预览 → 保存 → 导出）。

## 第三期：复刻
- [ ] 18. 新的内容 skill `shot-list`：按镜头切点取帧，用看图模型输出镜头表（版式映射、文字层级、取色、转场、节奏）。新增 `reference_shots` 表，任务走拆解队列。
- [ ] 19. 镜头表 → 本视频专用模版（由取色生成临时主题，只允许主题字段），镜头表可以在页面上修改。
- [ ] 20. 入口：拆解卡上的「复刻这支视频」，选题页的「从参考视频开始」。复刻方案页：结构预览，导入或按结构生成文稿，明确提示只复刻结构和风格。
- [ ] 21. 生成：版式镜头填字段；定制镜头交给 Agent，把镜头描述和参考帧作为 brief。
- [ ] 22. 对比视图：在 3–4 个时刻把原片和复刻并排显示，可以标「像 / 不像」并一键重做。可以把复刻存为模版。
- [ ] 23. 测试：模拟看图模型的镜头表解析与校验、模版转换、e2e（模拟数据走完复刻流程）。付费验收等「开始」。

## 第四期：MCP（本地 stdio）
- [ ] 24. 访问令牌：`api_tokens` 表，鉴权中间件支持 `Bearer` 令牌（按作用域：只读 / 读写 / 付费）；个人中心可以创建、吊销令牌，并显示最近使用时间。
- [ ] 25. `services/mcp/`：基于官方 `mcp` SDK 的 stdio 服务，HTTP 客户端读取 `AICREATER_TOKEN / AICREATER_API`。
- [ ] 26. 工具：选题、模版、文稿、视频、复刻、通用六组（见设计 §4）。付费工具不带 `confirm=true` 时只返回估价；长任务返回 `task_id`。
- [ ] 27. 测试：用 MCP 客户端走一遍 stdio 往返（`list_tools`；免费工具真调；付费工具确认前后的行为），令牌作用域测试。
- [ ] 28. README：「在 Claude Code / Cursor 里使用」，附配置示例。

## 每期收尾
- 全部测试：Python、TS、e2e。
- CHANGELOG 写一条带 HH:MM 的记录。README 同步更新。
- 提交；等用户说「推送」再推送。
