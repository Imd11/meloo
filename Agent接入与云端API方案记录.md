# Agent 接入与云端 API 方案记录

Last updated: current product discussion session.

## 目标

希望用户在任意 Agent 中完成内容生成后，可以直接调用 Meloo，把内容分发到 Meloo 支持的平台。

目标覆盖的 Agent 场景包括：

- 本机终端里的 GenAI CLI / Claude Code / Codex / Gemini CLI
- OpenClaw
- 未来其他支持工具调用的 Agent

## 最终结论

一句话结论：

**如果不想增加用户额外安装动作，那 Meloo 应该继续保持“浏览器插件是唯一安装物”，同时新增一个云端 API / 云端中转服务，由它连接外部 Agent 和用户已安装的 Meloo 插件。**

换句话说：

- 不推荐为了 Agent 接入，再让用户额外安装第二个本地程序
- 推荐做云端 API / 云端 relay
- 插件仍然是最终执行发布的载体

## 为什么不是“再装一个本地程序”

这次讨论里已经明确：

- 用户心智上不应该多一个安装动作
- 不管那个东西叫 bridge / helper / desktop app，本质上都是“再装一个东西”
- 这会增加理解成本、安装成本和转化阻力

因此，产品上应避免：

- 插件 + 本地桥接程序

而应优先考虑：

- 插件 + 云端绑定

## 推荐形态

推荐形态：

```text
Agent
  -> Meloo Cloud API / Relay
  -> User's Meloo Chrome Extension
  -> Browser page / logged-in platform
```

这里每层的职责是：

- `Agent`
  负责生成内容、决定平台、发起发布任务
- `Meloo Cloud API / Relay`
  负责接收任务、鉴权、排队、中转、回传状态
- `Meloo Chrome Extension`
  负责在用户本机浏览器里真正执行发布
- `Platform`
  负责最终保存草稿 / 发布成功

## 为什么需要云端 API / Relay

因为用户的 Agent 不一定都跑在本机。

典型问题：

- OpenClaw 可能部署在云端服务器
- 云端 Agent 无法直接访问用户本机的浏览器插件
- 如果没有中转层，就无法把“云端生成内容”变成“本机真实发布”

所以需要一个云端服务来完成：

- 接收外部 Agent 请求
- 识别目标用户
- 找到该用户在线的插件会话
- 下发发布任务
- 回收执行结果

## 推荐做成什么接口

建议第一版做最小化 API，不要一开始做大而全。

推荐的最小能力：

- `POST /api/v1/publish-jobs`
- `GET /api/v1/publish-jobs/{job_id}`
- `POST /api/v1/publish-jobs/{job_id}/confirm`

最小请求字段建议：

- `content_type`
  - `article` 或 `post`
- `title`
- `content`
- `platforms`
- `auto_publish`
- 可选：`cover_image`
- 可选：`images`
- 可选：`scheduled_at`

返回结果至少应包含：

- `job_id`
- 总体状态
- 各平台状态
- 各平台错误信息
- 成功平台的链接

## 是否要做 MCP

结论：

- 可以做
- 但应建立在云端 API / relay 已存在的前提下

原因：

- MCP 是给 Agent 调工具的协议
- 它不是执行层本身
- 真正的执行问题仍然要靠云端 relay + 浏览器插件解决

所以顺序应该是：

1. 先做云端 API / relay
2. 再在上层包装 MCP

## 部署建议

### 可以用什么

以下都可以实现：

- Railway
- Vercel
- Fly.io
- Render
- Hetzner Cloud / VPS

### 当前最推荐

第一推荐：

- `Railway`

原因：

- 更适合 persistent backend / worker / queue / 中转服务
- 比自己管 VPS 更省运维
- 比 Vercel 更适合作为“任务中转后端”

### Vercel 是否可以

可以。

但更适合：

- 官网前端
- 控制台前端
- 轻量 HTTP API

如果未来 relay 需要更重的长连接、worker、任务进程，Vercel 不是最顺手的主后端选择。

### 更便宜但更重的方案

- `Hetzner Cloud`

优点：

- 现金成本最低

缺点：

- 需要自己负责部署、监控、升级、数据备份和故障恢复

## 成本粗估

这里只记录 MVP 级别粗估，方便后续讨论，不作为最终采购预算。

### Railway

适合做第一版。

粗估：

- MVP 轻量版：`10-30 USD / 月`
- 加 queue / worker / DB 后：`30-80 USD / 月`

### Vercel

可做，但不建议作为唯一 relay 主后端。

粗估：

- MVP 轻量版：`20-50 USD / 月`
- 如果还要补其他 realtime / queue 组件，整体成本会继续上升

### Hetzner Cloud

现金最省。

粗估：

- 主机成本：`约 4-10 EUR / 月` 起
- 但额外增加明显运维成本

## 当前建议的实施顺序

后续真正开始做时，建议按这个顺序：

1. 定义最小 publish job API
2. 设计插件与云端的会话绑定机制
3. 让插件能够接收云端下发的 publish job
4. 回传平台级状态
5. 再决定是否包装 MCP

## 当前不做的内容

这次只记录方案，不进入实现。

明确暂缓：

- 不实现云端 API
- 不实现 relay
- 不实现 MCP
- 不实现新的本地 bridge 程序

## 恢复时的起点

后续恢复这项工作时，优先继续这三个问题：

1. 插件如何和云端建立稳定会话
2. publish job 的最小字段和状态机如何定义
3. 用户如何完成“插件安装后的一次性绑定”
