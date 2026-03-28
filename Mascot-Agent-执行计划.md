# Mascot LangGraph 本地 Agent 执行计划

## 目标

把右下角 `Mascot` 从“会聊天、会调用少量本地动作的助手”升级成“运行在用户本地、围绕文本创作与分发流程、能稳定执行多步骤任务的 LangGraph Agent”。

第一阶段不引入云后端、不引入 Supabase、不做跨设备同步；状态全部存本地。模型仍可调用外部 API。

---

## 核心原则

1. `local-first`
   - 任务状态、线程、审批、审阅建议都保存在本地。
   - Agent 运行在 `meloo` 页面上下文，不依赖远程任务编排服务。

2. `workflow + agent` 混合
   - 明确流程型动作走工具工作流。
   - 开放式文案改写、平台版本生成走 LLM 节点。

3. `默认不静默覆盖正文`
   - 新稿生成可直接应用。
   - 修改既有正文默认进入“待审阅/待确认”模式。

4. `用户始终可见、可控、可中断`
   - 每个任务有计划、步骤、状态。
   - 危险动作和正文覆盖必须审批。

5. `Markdown 仍然是真相`
   - Agent 只能提出编辑建议或生成完整新稿。
   - 最终仍然写回当前 Markdown 工作流。

---

## 任务范围

### 第一阶段必须支持

1. 基于当前正文改写、润色、翻译、压缩、扩写
2. 基于当前正文生成多平台版本
3. 新建文件并写入新稿
4. 打开/重命名/删除本地文件
5. 勾选平台、切换自动发布、触发同步
6. 对正文修改先生成待确认提案，再由用户接受或拒绝

### 第一阶段不做

1. 后台长时间运行
2. 页面关闭后继续执行
3. 跨设备同步
4. RAG/向量库
5. 多 Agent 协作
6. 自动网页研究
7. 完整 inline diff 审阅层

---

## 系统结构

### 1. UI 层

保留当前 `Mascot` 外观，但功能升级为任务面板：

- 聊天消息
- 任务计划
- 步骤状态
- 工具执行记录
- 审批卡片
- 审阅入口

### 2. Agent Runtime 层

目标架构使用 `LangGraph.js`，但要按阶段接入：

- Phase 1：先把任务状态、审批、工具编排从 UI 拼装逻辑抽离成正式 runtime 数据结构
- Phase 2：把现有 planner / continuation 替换为 LangGraph graph

### 3. Tool 层

把当前 `appContext` 里的动作正式工具化：

- `read_current_document`
- `open_local_file`
- `create_local_file`
- `rename_local_file`
- `delete_local_file`
- `transform_editor_content`
- `apply_editor_content`
- `select_publish_platforms`
- `toggle_auto_publish`
- `trigger_sync`

### 4. Persistence 层

全部本地：

- `chatDB`：会话消息
- `agentDB.tasks`：任务与步骤状态
- `agentDB.approvals`：正文覆盖审批
- 后续 `agentDB.suggestions`：审阅建议集合

---

## 数据模型

### AgentTask

- `id`
- `threadId`
- `goal`
- `status`
- `steps`
- `summary`
- `createdAt`
- `updatedAt`

### AgentTaskStep

- `id`
- `title`
- `toolName`
- `args`
- `status`
- `output`
- `approvalRequestId`

### AgentApprovalRequest

- `id`
- `threadId`
- `taskId`
- `kind`
- `title`
- `summary`
- `payload`
- `status`
- `createdAt`
- `updatedAt`

### 后续 SuggestionSet

第二阶段用于正文审阅：

- `id`
- `taskId`
- `title`
- `summary`
- `status`
- `edits[]`

---

## 用户体验设计

### A. 直接生成模式

适用于：

- “帮我写一篇新文章”
- “生成知乎版本”
- “创建一个新文件并写进去”

行为：

- Agent 生成完整结果
- 用户可一键应用到当前正文或新文件

### B. 修改审阅模式

适用于：

- “润色当前文章”
- “重写第二段”
- “把语气改得更克制”

行为：

- Agent 不直接覆盖正文
- 先生成待确认修改请求
- 用户可接受或拒绝

### C. 审批动作

第一阶段先实现：

- `接受本次修改`
- `拒绝本次修改`

第二阶段扩展：

- `接受全部`
- `拒绝全部`
- `逐条接受/拒绝`
- `进入正文审阅模式`

---

## 实施阶段

### Phase 1：任务与审批基础设施

目标：

- 把当前 Mascot 的多步骤工具执行改成正式任务状态
- 对正文覆盖动作增加审批
- 状态本地持久化

执行项：

1. 新增 `agentRuntime` 类型定义
2. 新增 `agentDB` 本地数据库
3. 扩展 `ChatMessage` 支持 `agentTaskId` 和 `approvalRequests`
4. 扩展任务与工具步骤状态，加入 `waiting_approval`
5. 让 `transform_editor_content` / `apply_editor_content` 默认返回待审批提案，不直接覆盖正文
6. 在 Mascot 中渲染审批卡片
7. 接受/拒绝动作持久化，并在接受时真正写回编辑器

交付标准：

- AI 改写正文时，正文不会被静默覆盖
- 用户能在 Mascot 中接受或拒绝修改
- 任务、审批状态刷新后仍可恢复

### Phase 2：LangGraph Runtime 接入

目标：

- 用 `LangGraph.js` 替换当前手写 planner / continuation 逻辑

执行项：

1. 定义 graph state
2. 定义节点：
   - `classify_intent`
   - `collect_context`
   - `plan_task`
   - `generate_output`
   - `request_approval`
   - `apply_result`
   - `finalize`
3. 本地 checkpoint 接入 IndexedDB
4. 把当前工具执行迁入 graph node

交付标准：

- 任务可恢复
- 每一步状态可解释
- 后续可自然扩展更多审批和审阅逻辑

### Phase 3：正文审阅模式

目标：

- 在中间编辑区直接展示 AI 修改建议

执行项：

1. 设计 `SuggestionSet`
2. 生成段落/chunk 级改写建议
3. 编辑区新增 `Review` 显示层
4. 支持：
   - 单条接受
   - 单条拒绝
   - 全部接受
   - 全部拒绝

交付标准：

- AI 修改结果不只停留在聊天区，而是直接映射到正文 UI

### Phase 4：多步骤办公任务

目标：

- 让 Agent 更像真正任务代理

执行项：

1. 多文件归纳与新稿生成
2. 多平台版本批量生成
3. 任务确认点
4. 错误恢复和 retry
5. 更明确的执行日志

---

## 立即执行顺序

当前严格按以下顺序推进：

1. 完成 Phase 1 数据结构与本地持久化
2. 完成 Phase 1 审批卡片与正文覆盖确认
3. 验证构建与任务状态恢复
4. 再进入 Phase 2 的 LangGraph 接入

---

## 当前这一轮必须完成的代码范围

1. 新增本地 Agent 类型与数据库
2. 扩展 Mascot 的任务状态
3. 扩展 Mascot 的审批流
4. 把文本改写从“直接写入”改成“待确认后写入”
5. 保证本地会话和审批状态可以恢复
