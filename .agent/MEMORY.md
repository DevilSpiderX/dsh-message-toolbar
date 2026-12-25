# Active Tasks

- 暂无进行中切片；已完成切片见下方索引。

# 历史决策与踩坑索引（L1）

- [2026-12-25] 重答预隐藏、独立标记与 15 秒 TTL -> plugin.client.js:markPendingPrompt / rerunTurnInPlace | commit a2507f7
- [2026-12-23] 过滤聊天 DOM 扫描、引用行保留宿主预览 -> plugin.client.js:mutationsNeedScan / quoteish | commit a74205d
- [2026-12-17] DSH rc.3 兼容范围与双语说明 -> package.json:engines.dsh / peerDependencies | commit 77a5e97
- [2026-12-17] 失败重答沿用当前模型、旧变体保留所选模型 -> plugin.client.js:regenerationModel | commit 77a5e97
- [2026-12-14] Issue #1 按会话隐藏空版本页签 -> plugin.client.js:hasVersionHistory / installVersionViewFilter | commit 4cd6656
- [2026-12-14] PR #2 Markdown 提问气泡行距 -> plugin.client.js:UserRow | commit 3196484
- [2026-12-10] 从原始持久日志核对其他宿主的重答并在写前复查入队。240 项通过、1 项文件符号链接权限跳过；隔离 DSH 双宿主和 Edge 分支、删除验证通过 -> commit 08c961d | lib/index.js:251, lib/session-record.js:45
- [2026-12-10] 编辑器按回答保存草稿，按回答身份和原文版本核对写入 -> commit 8a33c92 | plugin.client.js:2957, lib/index.js:985
- [2026-12-10] 进程级重答归属、取消和中断恢复，双进程退场及真实 DSH 引擎验证 -> commit 6f1b64a | lib/index.js:247, lib/retry-owner.js:16
- [2026-12-10] 删除已确认后淡出收拢；过期删除确认按回答身份拒绝 -> commit 77d8c27 | plugin.client.js:1194
- [2026-12-10] 写入及回滚在状态锁内校验选中路径的原始快照，保留跨宿主已提交编辑 -> commit ffd0f1a | lib/state-store.js:148
- [2026-12-10] 回答分支恢复、旧选择首次追问和未挂载行隐藏（218 项通过、1 项符号链接权限跳过；隔离 DSH 引擎和 Chromium 通过）-> commit fd4a316 | lib/in-session-context.js:39, lib/index.js:1851, plugin.client.js:1185
- [2026-11-25] 接入 agent-coding：AGENTS.md + 本文件，133 项通过（已知失败 2 处留待切片）-> commit 9004bd7 | AGENTS.md
- [2026-11-25] 修复自动化会话无人工消息时「重新生成」报"没有可操作的提问"（19 项新增回归，全量 209 通过）-> commit cb0a0ca | lib/index.js, lib/in-session-context.js
- [2026-11-25] 推送 GitHub 并 `npm run sync -- desktop` 同步 20 个文件（SHA-256 与仓库一致，209 通过）-> commit 2fe6562 | scripts/sync-profile.mjs

# 经验与交接（Agent 自主维护）

- **重答隔离验证**：261 通过、1 跳过；改后 6 次同题可见行峰值均为 1、重复均为 0 ms。证据在 `Temp/dsh-toolbar-perf-20261225-004630`；用户已核实会话存储隔离并清理临时实例。隔离验证不代表日常桌面已加载。
- **卡顿只读基线**：隔离会话采到 27 个物理 turn。A 滚动和工具卡操作的 3 次采样未触发探针覆盖的两类 `querySelectorAll`；B–D 每次采样两类查询合计约 1.1–10.6 ms。D 切回长会话至目标工具栏挂载约 267–296 ms（含宿主加载、渲染及 Playwright 等待，不等于点击延迟）；该段查询仅 1.1–1.4 ms，现有证据不支持优先合并每行 React root 或重写 `syncStrayNotices`。原始证据见同一临时目录的 `A1–C3`、`warmD1–warmD3` 样本。
- **会话版本页签**：只在状态确认无其他独立 session 时过滤共享 View 列表；未知状态保留入口，若当前选中的页签被隐藏则切回 Chat。
- **提问气泡**：Markdown 覆盖层与普通气泡共用基类。用双类选择器覆盖 `pre-wrap`，避免渲染器插入的块间换行显示为空行。
- **跨宿主重答**：DSH 冷读会为仍在运行的轮次补上中断标记。其他宿主修改分支时须以同一份原始持久日志判定结束、选定目标并生成写回内容；本地入队情况在写回前复核。
- **同轮草稿**：旧格式的多个回答可能共用轮号及完全相同的正文。编辑时按回答 ID 保存草稿，提交时同时核对打开时的原文版本，防止串写和覆盖其他窗口已确认的修改。
- **旧回答分支**：按原始轮次重建旧重答与各自的后续，首次新轮开始时固定旧选择；已保存的旧导入器特征和显式文本备选父边可用于恢复。旧格式没有逐次切换记录，无法判定的已保存归属沿用原选择；页面整轮可见性跟随会话状态，独立于回答行是否挂载。
- **本地插件更新**：先区分实体副本和指向源码的 Junction；仓库构建不会更新实体副本。获授权后再同步实体安装并比对 SHA-256；磁盘一致不等于运行中的宿主已加载。
- **自动化重答输入身份**：人工提问 `turn.user` 与轮次发起输入 `turn.input` 必须区分；自动化用 `schedule` 来源，早期失败可从持久 inbox claim 恢复；同轮后续人工 steer 及其编辑不能覆盖原输入 ID/来源/内容，pending 与模型历史须以原输入关联。
- **宿主/客户端边界**：`package.json` 宿主入口 `lib/index.js`；`plugin.client.js` 是宿主提供 React 的客户端源，`scripts/build-client.mjs` 包装成 IIFE 写入 `lib/client.js`。改源后必须构建，不能手改生成文件或用 ESM 语法直接检查源。
- **同会话回答路径**：`lib/index.js` 用原 agent 的 `followup` 重答；`lib/in-session-context.js` 管理选中回答与后续消息。保留 DSH 原始追加式日志；版本树导航只处理既有会话，普通重答不新建/归档会话。
- **持久化与兼容**：`lib/state-store.js` 存 `~/.dsh/message-toolbar/state.json`（schema 1）；`lib/durable-state.js` 负责校验、跨进程锁、合并与原子替换。成功确认前需 flush；损坏或未知状态要报错保留，不能清空重建。
- **鉴权与撤销**：`lib/index.js` 通过 `webServer.register` 注册 `/message-toolbar` 且 `auth: 'required'`，保留 peer 校验；`lib/workspace-revert.js` 的磁盘撤销独立于回答选择，需显式用户操作与路径内容校验，切换回答 ≠ 自动回滚文件。
- **验证边界**：按 `AGENTS.md` 的聚合命令验证。旧 harness 和同步夹具的失败不是当前基线，不应作为默认忽略项；测试仍不写真实 profile。
- **DSH rc.3 兼容维护**：把声明兼容范围与本轮实际核查版本分开表述；Electron 真引擎验证须观察到 `PASS` 输出，Electron 无输出且退出码为零不能算作测试通过。
- **回答重答模型来源**：回答工具栏的原始/失败回答必须省略 `model`，让宿主读取当前会话选择；仅选中带完整 provider/model 的旧式变体时传其记录模型。菜单显示仍使用 `currentModel()`，不要复用为重答参数。
