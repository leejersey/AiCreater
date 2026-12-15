# Agent 工作室（开发计划，2026-12-14）

设计见 `docs/superpowers/specs/2026-12-14-agent-studio-design.md`。取代 `2026-12-14-templates-editing-recreate-mcp.md` 的第二至第四期（第一期保留）。分五期，每期测试通过后提交并记 CHANGELOG。付费调用（配音、检索、拆解）只在用户说「开始」后做验收；Codex / Antigravity 用用户自己的账号，跑真实会话前同样先问。

进度：第一期完成（Python 单元 295、数据库 80、TS 259 全部通过；用个人令牌让真实的 Codex 经 MCP 读取模版与项目，答对）。与计划的差别：工具名不加 `aicreater_` 前缀（服务名已区分）；定制画面作为第三种免费版本 `model = 'custom'`；外部 Agent 的付费请求暂时在现有工作台顶部确认，第四期移到左侧面板。第二期完成：网页后端启动真实的 Codex（50 秒）和 Antigravity（23 秒）会话，经 MCP 读出项目并答对；Codex 的用户自有 MCP 服务在我们的会话里关闭；agy 调我们自己的工具自动放行，其他权限问用户。

## 第一期：MCP 服务与令牌
- [x] 1. 探路：录下 `codex exec --json` 和 `agy acp` 的真实输出（新建会话、续接、工具调用、权限请求、MCP 挂载），写成契约样本，确认协议细节后再定适配层的接口。
- [x] 2. `api_tokens` 表：个人令牌（个人中心可以创建、吊销）和会话令牌（只能操作一个项目、30 分钟后失效）；鉴权支持 `Bearer`。
- [x] 3. `confirmations`：付费工具在没有确认码时返回估价；确认码一次性、有过期时间、绑定这次调用的参数。
- [x] 4. `services/mcp/`：基于官方 `mcp` SDK 的 stdio 服务，实现设计 §2 的工具（项目、文稿、模版与版式、画面、声音、审核与导出、任务；灵感组先接热点和检索）。
- [x] 5. `check_scene` / `write_scene`：读取工作目录里的 `Scene.tsx` 跑全部关卡，返回审计结果和关键帧路径；`render_chapter` 支持定制源码（作为第三种免费版本，`model = 'custom'`）。
- [x] 6. 测试：MCP 客户端走一遍 stdio 往返，覆盖工具清单、免费工具、付费工具确认前后、令牌作用域和过期。

## 第二期：Agent 会话
- [x] 7. `agent_sessions` / `agent_events` 表；会话管理（每个项目一个工作目录，同步 `AGENTS.md` 和 skills），进程的启停、超时和清理。
- [x] 8. Codex 适配：`codex exec --json --sandbox workspace-write -C <dir> -c mcp_servers.aicreater…`，用 `resume` 续接；事件转换为统一格式。
- [x] 9. Antigravity 适配：`agy acp`（ACP stdio）。新建会话时带上 MCP 服务；权限请求转成确认卡。
- [x] 10. 接口：创建会话、发消息、停止、确认 / 拒绝、事件 SSE（可以从任意序号续看）、检测本机 Agent（是否已安装、已登录、可用模型）。
- [x] 11. 测试：用录下的样本回放两个适配器；会话的续接与停止；付费确认走通全链路（用模拟工具）。

## 第三期：skill
- [x] 12. `packages/agent-skills/`：`video-workflow`、`script-writing`（整理自内容 skill）、`templates`（由 `template.json` 生成）、`layouts`（由版式 JSON 生成）、`scene-craft`（整理自 Scene Agent 的 skill）。
- [x] 13. 项目里的自定义 skill（工作目录的 `skills/`），左侧输入 `/skill` 可以选。
- [x] 14. 测试：skill 生成脚本的输出与源文件一致；`AGENTS.md` 里列出的工具与 MCP 工具清单一致。

## 第四期：项目页（左 Agent、右编辑）
- [ ] 15. `/p/:id` 双栏布局，宽度可拖动，窄屏时上下排列。
- [ ] 16. 左栏：选择 Agent、对话流（消息、思考、工具卡、确认卡）、输入框（`/skill`、`@章节`）、停止。
- [ ] 17. 右栏「编辑」：预览播放器（拼接各章当前版本）、章节时间线（排序、停留、转场、背景音乐轨）、属性面板（口播、版式字段、主题）。
- [ ] 18. 拼接支持停留、四种转场、背景音乐（音量、淡入淡出、口播时自动压低）、字幕样式；对应的编辑工具和接口。
- [ ] 19. 右栏「文稿」「灵感」（热点、拆解，可「发给 Agent」）、「任务与费用」。
- [ ] 20. 首页一句话新建项目；作品库进入新页面；旧页面下线（旧项目照常打开）。
- [ ] 21. 测试：TS 单元测试（事件流渲染、时间线操作）、浏览器检查（模拟 Agent 事件流：工具卡、确认卡、右侧实时刷新、手动编辑）。

## 第五期：外部连接与验收
- [ ] 22. 个人中心「连接你的 Agent」：生成令牌，给出 Codex（`codex mcp add`）、Antigravity（`agy mcp add`）、Claude Code（`claude mcp add`）的配置命令。
- [ ] 23. README 和文档按新结构重写。
- [ ] 24. 真实会话验收（等「开始」）：用 Codex 和 Antigravity 各做一支视频，覆盖对话写稿、套模版、改版式、写一章定制画面、配音（付费）和导出；在外部终端里用 Codex 连 MCP 做同样的事，网页右侧实时显示。

## 每期收尾
- 全部测试：Python、TS、浏览器检查。
- CHANGELOG 写一条带 HH:MM 的记录，README 同步更新。
- 提交；等用户说「推送」再推送。
