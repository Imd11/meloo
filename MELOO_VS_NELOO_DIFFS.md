# Meloo 与 Neloo 当前不一致点清单

本文只列当前代码里仍然和 `/Users/yang/Desktop/agent/neloo` 不一致的地方，重点看 AI 输出阶段、任务时间线、图标与状态语义。

## 结论

当前 Meloo 还没有和 Neloo 100% 一样。

已经接近的部分：

- 多步骤任务会先出现思考，再进入任务流程
- `write_todo` 不再作为可见二级步骤泄露
- 任务过程已经在主聊天区按层级渲染
- 二级工具步骤 `running` 时持续旋转，这一点和 Neloo 一致

仍然不一致的部分如下。

## 1. 思考块组件不一致

Neloo 组件：

- [ThinkingBlock.tsx](/Users/yang/Desktop/agent/neloo/frontend/src/app/components/ui/agentic/ThinkingBlock.tsx)

Meloo 组件：

- [HierarchicalTaskView.tsx](/Users/yang/Desktop/Chrome-Extensions/meloo/src/popup/components/HierarchicalTaskView.tsx)

差异：

- Neloo 的思考块是胶囊结构
- 流式时左侧图标是 `Loader2`
- 结束后左侧图标变成 `Lightbulb`
- 有展开/收起箭头
- 有时间计数 `elapsed`

Meloo 现状：

- 仍然是左侧虚线 + 斜体文本
- 没有 Neloo 同款胶囊
- 没有 `Loader2 -> Lightbulb` 的同款图标切换
- 没有 Neloo 那套时间显示和交互结构

影响：

- 用户在 AI 思考阶段看到的视觉层级和 Neloo 不一致
- 图标和状态语义不一致

## 2. 一级任务节点不一致

Neloo 组件：

- [TaskCard.tsx](/Users/yang/Desktop/agent/neloo/frontend/src/app/components/ui/agentic/TaskCard.tsx)

Meloo 组件：

- [HierarchicalTaskView.tsx](/Users/yang/Desktop/Chrome-Extensions/meloo/src/popup/components/HierarchicalTaskView.tsx)

Neloo 状态语义：

- `pending` -> `Circle`
- `in_progress` -> `Loader2 animate-spin`
- `completed` -> `CheckCircle2`
- `failed` -> `XCircle`

Meloo 现状：

- 虽然已经去掉了错误的“时钟”图标
- 但现在还是手写 SVG，不是 Neloo 同一套图标组件
- 也不是 Neloo 的 `TaskCard` 容器和样式结构

差异点：

- 图标来源不同
- 线条、缩进、标题 hover、展开交互不同
- `waiting_approval` 当前被按 `in_progress` 处理，不是 Neloo 原生状态集合

影响：

- 一级任务节点“看起来接近”，但不是完全一样

## 3. 二级工具步骤组件不一致

Neloo 组件：

- [ToolStep.tsx](/Users/yang/Desktop/agent/neloo/frontend/src/app/components/ui/agentic/ToolStep.tsx)

Meloo 组件：

- [ToolStep.tsx](/Users/yang/Desktop/Chrome-Extensions/meloo/src/popup/components/agentic/ToolStep.tsx)

Neloo 行为：

- `running` 时左侧统一为 `Loader2`
- `complete` 时显示工具图标
- `error` 时右侧显示 `XCircle`
- 组件样式是 Neloo 自己那套 capsule 结构

Meloo 现状：

- 行为语义接近，但仍然使用我们自己写的内联 SVG
- 不是 Neloo 直接使用的 lucide 图标组件
- label、输入摘要、hover 和颜色细节仍然有偏差

差异点：

- 图标本体不一样
- 工具名字和摘要文案不完全一样
- 展开区样式和 Neloo 不完全一样

影响：

- 用户看到的二级工具步骤不是 Neloo 原样

## 4. 工具图标映射不一致

Neloo 的工具映射：

- `search_web`
- `execute_python`
- `read_file`
- `write_file`
- `task`
- `default`

位置：

- [ToolStep.tsx](/Users/yang/Desktop/agent/neloo/frontend/src/app/components/ui/agentic/ToolStep.tsx)

Meloo 的工具映射：

- `read_current_editor_state`
- `open_local_file`
- `create_local_file`
- `rename_local_file`
- `delete_local_file`
- `transform_editor_content`
- `apply_editor_content`
- `switch_content_tab`
- `select_publish_platforms`
- `toggle_auto_publish`
- `trigger_sync`
- `write_todo`

位置：

- [ToolStep.tsx](/Users/yang/Desktop/Chrome-Extensions/meloo/src/popup/components/agentic/ToolStep.tsx)

差异：

- 两个项目的工具集合本身不同
- 所以就算视觉完全模仿，图标映射也无法“天然一致”
- 当前 Meloo 只是做了“接近 Neloo 的视觉语义”，不是完全同一套图标表

影响：

- 你如果按“每一个工具图标都必须一样”验收，目前还不满足

## 5. 一级任务容器结构不一致

Neloo：

- 用 `TaskCard` 统一包裹任务节点和其子内容
- 任务头部、连接线、展开区是一体的

Meloo：

- 还是自己在 [HierarchicalTaskView.tsx](/Users/yang/Desktop/Chrome-Extensions/meloo/src/popup/components/HierarchicalTaskView.tsx) 里拼时间线
- 没有复刻 Neloo 的 `TaskCard` 组件结构

差异：

- 线条高度计算不同
- 头部和 children 的缩进关系不同
- hover/展开/折叠的交互不同

影响：

- 整体层级感接近，但 DOM 结构和视觉细节不是 Neloo 原样

## 6. 消息时间线解释层不一致

Neloo：

- 直接基于原始 assistant/tool 消息构建时间线
- 入口在 [messageGrouping.ts](/Users/yang/Desktop/agent/neloo/frontend/src/lib/messageGrouping.ts)

Meloo：

- 现在是基于本地生成的 `taskSnapshots` 事件流来重建时间线
- 入口在 [HierarchicalTaskView.tsx](/Users/yang/Desktop/Chrome-Extensions/meloo/src/popup/components/HierarchicalTaskView.tsx)
- 事件写入逻辑在 [taskSnapshots.ts](/Users/yang/Desktop/Chrome-Extensions/meloo/src/popup/lib/taskSnapshots.ts) 和 [Mascot.tsx](/Users/yang/Desktop/Chrome-Extensions/meloo/src/popup/components/Mascot.tsx)

差异：

- Neloo 直接消费原始消息协议
- Meloo 消费的是本地生成的等价事件流

影响：

- 渲染效果可以接近
- 但底层工作逻辑不是 100% 同一套

## 7. 任务模式入口不一致

Neloo：

- 只要全局 `todos.length > 0`，聊天区直接切任务模式
- 见 [ChatInterface.tsx](/Users/yang/Desktop/agent/neloo/frontend/src/app/components/ChatInterface.tsx)

Meloo：

- 当前通过 `messageHasTaskStructure()` 判断是否进入任务模式
- 只认 `taskSnapshots` 里是否出现 `write_todos`
- 见 [Mascot.tsx](/Users/yang/Desktop/Chrome-Extensions/meloo/src/popup/components/Mascot.tsx)

差异：

- Neloo 入口是全局流状态
- Meloo 入口是消息级时间线事件判断

影响：

- 任务模式切换行为接近，但不是同一入口机制

## 8. 审批卡与内容审阅方式不一致

Neloo：

- 当前参考代码里没有和 Meloo 完全相同的“内容改写审批卡”链路

Meloo：

- 已经改成编辑器内联 diff 审阅
- 位置在 [ContentEditor.tsx](/Users/yang/Desktop/Chrome-Extensions/meloo/src/popup/components/ContentEditor.tsx)

差异：

- 这块已经不是简单的 Neloo 复刻，而是 Meloo 自己的产品需求扩展
- 即使体验合理，也不能叫“和 Neloo 一模一样”

影响：

- 如果验收标准是“严格按 Neloo”，这块天然会偏离

## 9. 复制、应用、建议问题等尾部动作不一致

Neloo：

- 任务视图底部动作和建议问题是它自己的主应用逻辑

Meloo：

- 复制、应用、建议问题仍然沿用我们自己的消息和编辑器语义
- 这些按钮在 [HierarchicalTaskView.tsx](/Users/yang/Desktop/Chrome-Extensions/meloo/src/popup/components/HierarchicalTaskView.tsx) 里按 Meloo 场景接入

差异：

- 图标、按钮集合、动作定义、点击后行为都不是 Neloo 原样

影响：

- 用户看到的任务结束区不可能完全和 Neloo 一致

## 10. 仍然必须修改的点

如果目标是“严格和 Neloo 一模一样，包括每一个图标”，还必须继续改：

1. 把 Meloo 的 `ThinkingBlock` 改成 Neloo 同款胶囊
2. 把一级任务节点直接改造成 Neloo `TaskCard` 结构
3. 把二级 `ToolStep` 改成 Neloo 同款 lucide 图标和同款样式
4. 把时间线容器的线条、缩进和展开交互改成 Neloo 同结构
5. 如果要做到底层也一致，还要把 `taskSnapshots` 替换成直接消费原始 assistant/tool 消息协议

## 当前判断

当前状态不是 100% 一样。

可以说：

- 任务流程语义已经比较接近
- 但 AI 输出阶段的每一个图标、每一个状态组件、每一个容器结构，还没有完全和 Neloo 一样

如果要按“严格一模一样”验收，这份清单里的差异都还需要继续收平。
