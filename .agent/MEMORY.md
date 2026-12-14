# Active Tasks

- [x] 适配 DSH 0.3.0-rc.1（最小方案，2026-12-14）：`engines.dsh` 与 `peerDependencies["@deepseek-ai/dsh"]` 由 `>=0.2.2-rc.5 <0.3.0-0` 改为 `>=0.2.2-rc.5 <0.4.0-0`（0.3.0-rc.1 不满足旧范围；DSH 用 `semver.satisfies(..., { includePrerelease: true })` 判定）。
  - 宿主 12 组 API（sessions/sessionPersistence/sessionQuery/agents/llm/webServer/agent.*）与客户端 8 个面（dsh.client.inject 模块、slots 与 4 个 slot 名、sessions/uiConversation/locale/uiWorkspace、MarkdownText、React 19、模块表）源码级核对全部兼容，未改业务代码。
  - 版本号保持 1.12.5（用户决定）；记录在 `docs/dsh-0.3.0-rc.1-migration.md`（本地忽略）。本工作区无 `test/`、未安装 0.3，真机冒烟留待升级后；需冒烟的两处是用户行 DOM 选择器（`_userStack`/`_bubble` 已迁组件）与 rail 快照形状。
- [x] 回答分支与上下文隔离：同一道提问仅选中一个回答；切换时只显示所选分支的后续消息，继续追问只向模型发送该路径，切回可恢复原分支。
- [x] 排查严重逻辑错误：跨宿主重答写回与同步入队失败回滚均在持久化锁内校验原快照；旧写入返回 409，保留已确认的并发编辑。
- [x] 优化删除消息的动画与交互：宿主确认后可见行在 160 ms 内淡出、收拢，减少动效时直接更新；合并双击，校验确认框打开时的回答 ID，刷新超时时提示删除已保存。
- [x] 修复跨宿主重答归属竞争：保护入队前和生成中的分支，验证明确取消、迟到入队、热卸载和进程退出。
- [x] 锁定回答编辑器打开时的回答和正文；切换到另一回答或被其他窗口先行修改时保留草稿、拒绝覆盖。
- [x] 核查跨宿主冷读和滞后内存日志。真实双宿主验证了重答期间拒绝编辑、真实取消落盘后允许编辑；提交分支切换前再次检查待发送的追问。
- [x] 修复用户消息 Markdown 气泡的多余空行（CSS 层叠顺序）：`.mtt-bubble-md{white-space:normal}` 被后声明的 `.mtt-bubble{...white-space:pre-wrap}` 覆盖，官方渲染器块间的字面 `'\n'` 因而画成整行空行。改双类选择器并收紧块间距。（2026-12-02）
  - 根因不是 Markdown 解析，而是同一 CSS 数组内同特异性 `(0,1,0)` 的声明顺序：`.mtt-bubble-md` 在前、`.mtt-bubble` 在后。改双类 `.mtt-bubble.mtt-bubble-md`（`(0,2,0)`）并置于 `.mtt-bubble` 之后，覆盖不再依赖数组顺序；气泡内 `p/ul/ol/blockquote/pre` 的 margin 由 16px 收到 8px。
  - 浏览器实证（`.tmp/bubble-before-after.html`，真实 166 条插件 CSS + 官方渲染器 DOM 形状）：修复前 474px、修复后 236px；纯文本气泡仍为 `pre-wrap`（不受影响）。
  - 本工作区无 `test/` 目录，全量测试无法运行；构建、`node --check lib/index.js`、`git diff --check` 通过。未运行 `npm run sync`、未重启 DSH，真实 profile/GUI 未验收。

- [x] 推送自动化重答修复到 GitHub，并更新本地 desktop 插件。（2026-11-25；用户已明确授权推送与同步）
  - `npm run sync -- desktop` 已完成，安装目录内全部 20 个同步文件的 SHA-256 与仓库一致；安装版本仍为 1.12.5，四个模块语法检查通过。重新运行全量测试：209 通过、1 项符号链接权限跳过、0 失败；没有重启日常 DSH，需要用户完全退出后重新打开加载。

# 历史决策与踩坑索引（L1 指针，格式：`[日期] 主题 -> commit <短哈希> | 文件:行`）

- [2026-12-14] 适配 DSH 0.3.0-rc.1：只放宽 dsh 版本范围（`<0.3.0-0` 不含预发布 `0.3.0-rc.1`，改 `<0.4.0-0`），宿主/客户端 API 源码级核对无断点 -> commit 5cad54e | package.json:42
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

- **跨宿主重答**：DSH 冷读会为仍在运行的轮次补上中断标记。其他宿主修改分支时须以同一份原始持久日志判定结束、选定目标并生成写回内容；本地入队情况在写回前复核。
- **同轮草稿**：旧格式的多个回答可能共用轮号及完全相同的正文。编辑时按回答 ID 保存草稿，提交时同时核对打开时的原文版本，防止串写和覆盖其他窗口已确认的修改。
- **旧回答分支**：按原始轮次重建旧重答与各自的后续，首次新轮开始时固定旧选择；已保存的旧导入器特征和显式文本备选父边可用于恢复。旧格式没有逐次切换记录，无法判定的已保存归属沿用原选择；页面整轮可见性跟随会话状态，独立于回答行是否挂载。
- **本地插件更新**：真实 desktop profile 必须通过 `npm run sync -- desktop` 复制运行文件，构建仓库本身不会更新已安装副本；同步后逐文件比对 SHA-256，宿主需完全退出后重开才加载。
- **自动化重答输入身份**：人工提问 `turn.user` 与轮次发起输入 `turn.input` 必须区分；自动化用 `schedule` 来源，早期失败可从持久 inbox claim 恢复；同轮后续人工 steer 及其编辑不能覆盖原输入 ID/来源/内容，pending 与模型历史须以原输入关联。
- **宿主/客户端边界**：`package.json` 宿主入口 `lib/index.js`；`plugin.client.js` 是宿主提供 React 的客户端源，`scripts/build-client.mjs` 包装成 IIFE 写入 `lib/client.js`。改源后必须构建，不能手改生成文件或用 ESM 语法直接检查源。
- **同会话回答路径**：`lib/index.js` 用原 agent 的 `followup` 重答；`lib/in-session-context.js` 管理选中回答与后续消息。保留 DSH 原始追加式日志；版本树导航只处理既有会话，普通重答不新建/归档会话。
- **持久化与兼容**：`lib/state-store.js` 存 `~/.dsh/message-toolbar/state.json`（schema 1）；`lib/durable-state.js` 负责校验、跨进程锁、合并与原子替换。成功确认前需 flush；损坏或未知状态要报错保留，不能清空重建。
- **鉴权与撤销**：`lib/index.js` 通过 `webServer.register` 注册 `/message-toolbar` 且 `auth: 'required'`，保留 peer 校验；`lib/workspace-revert.js` 的磁盘撤销独立于回答选择，需显式用户操作与路径内容校验，切换回答 ≠ 自动回滚文件。
- **验证边界**：`package.json` 只有 `build`/`sync`/`prepack`，旧文档里的 `npm test` 不适用；实际回归是 `test/*.test.mjs`（Node 测试运行器 + 隔离 home）。`test/`、`docs/` 本地忽略；`scripts/sync-profile.mjs` 会写真实 profile，常规验证不跑它。
- **合并上游**：`git merge upstream/main` 到 `dsx/main` 时唯一冲突是 `.agent/MEMORY.md`（两边都在 Active Tasks 顶部追加记录），按时间倒序合并双方条目即可；`plugin.client.js`/`lib/client.js` 自动合并能保留双类 `.mtt-bubble.mtt-bubble-md` 修复，但合并后仍须 `npm run build` 重新生成 `lib/client.js` 并复核生成产物含该规则。
- **dsh 版本范围与预发布**：DSH 用 `semver.satisfies(v, range, { includePrerelease: true })` 判定插件兼容性（`packages/boot/app-boot/src/plugin-compatibility.ts`）；`<0.3.0-0` 不覆盖 `0.3.0-rc.1`（预发布比较 `rc.1 > 0`），要写到 `<0.4.0-0`。跨版本核对用 `git show dsh-v0.2.2-rc.5:<path>` 逐文件对比，不必等安装或旧 checkout。
