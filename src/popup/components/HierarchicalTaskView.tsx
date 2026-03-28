import React, { useMemo } from 'react';
import type { ChatMessage, TodoItem, ToolStepRecord } from '../lib/chatDB';
import type { AgentApprovalRequest } from '../lib/agentRuntime';
import { ApprovalCard } from './agentic/ApprovalCard';
import { TaskCard } from './agentic/TaskCard';
import { ThinkingBlock } from './agentic/ThinkingBlock';
import { ToolStep } from './agentic/ToolStep';
import { LoaderIcon } from './agentic/icons';

interface HierarchicalTaskViewProps {
  messages: ChatMessage[];
  isStreaming: boolean;
  renderMarkdown: (content: string) => { __html: string };
  copiedActive: boolean;
  appliedActive: boolean;
  onCopy: (text: string, messageIndex: number) => void;
  onApply: (text: string, messageIndex: number) => void;
  onSuggestionClick: (question: string) => void;
  onApprovalAction: (messageIndex: number, approval: AgentApprovalRequest, nextStatus: 'accepted' | 'rejected') => void;
}

type TimelineEvent =
  | {
      id: string;
      type: 'todo_node';
      title: string;
      status: TodoItem['status'];
    }
  | {
      id: string;
      type: 'user_message';
      messageIndex: number;
      text: string;
      sticky: boolean;
    }
  | {
      id: string;
      type: 'markdown_text';
      messageIndex: number;
      text: string;
      indent: boolean;
    }
  | {
      id: string;
      type: 'thinking';
      text: string;
      indent: boolean;
    }
  | {
      id: string;
      type: 'tool_step';
      messageIndex: number;
      step: ToolStepRecord;
      indent: boolean;
    }
  | {
      id: string;
      type: 'approval';
      messageIndex: number;
      approval: AgentApprovalRequest;
      indent: boolean;
    }
  | {
      id: string;
      type: 'typing';
      indent: boolean;
    };

const PINNED_USER_TOP_OFFSET = 8;
const PINNED_REPLY_RESERVE_HEIGHT = 180;

const getIncrementalChunk = (previous: string, next: string) => {
  if (!previous) return next;
  if (next.startsWith(previous)) {
    return next.slice(previous.length);
  }
  return next;
};

const TypingIndicator: React.FC = () => (
  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '4px 12px', borderRadius: 999, background: 'rgba(228,228,231,0.7)', border: '1px solid rgba(228,228,231,0.8)' }}>
    <span style={{ color: '#71717A', display: 'inline-flex', alignItems: 'center' }}>
      <LoaderIcon size={14} />
    </span>
    <span style={{ color: '#71717A', fontSize: 13 }}>正在执行</span>
  </div>
);

const buildEventTimeline = (messages: ChatMessage[], isStreaming: boolean): TimelineEvent[] => {
  const events: TimelineEvent[] = [];
  const todoNodes = new Map<string, Extract<TimelineEvent, { type: 'todo_node' }>>();
  const toolStepEvents = new Map<string, Extract<TimelineEvent, { type: 'tool_step' }>>();
  const approvalEvents = new Map<string, Extract<TimelineEvent, { type: 'approval' }>>();
  const todoMeta = new Map<string, { title: string; status: TodoItem['status'] }>();
  const todosByScope = new Map<string, TodoItem[]>();

  let currentTodoKey: string | null = null;
  let inFinalAnswer = false;
  let hasAnyTodoSnapshot = false;

  const lastMessageIndex = messages.length - 1;
  const lastAiMessage = messages[lastMessageIndex]?.role === 'ai' ? messages[lastMessageIndex] : null;
  const lastAiHasTaskSnapshots = !!lastAiMessage?.taskSnapshots?.some((snapshot) => snapshot.kind === 'write_todos');
  const lastAiHasVisibleResponse = !!(lastAiMessage?.text || '').trim() || !!(lastAiMessage?.reasoning || '').trim();
  const pinnedUserIndex =
    isStreaming &&
    lastAiHasTaskSnapshots &&
    messages[lastMessageIndex - 1]?.role === 'user'
      ? lastMessageIndex - 1
      : -1;

  const scopeForMessage = (message: ChatMessage) =>
    message.agentTaskId || 'conversation';

  const normalizeTodoKey = (scope: string, todo: Pick<TodoItem, 'id' | 'title'>) =>
    `${scope}:${(todo.id || todo.title).trim()}`;

  const resolveTodoKeyById = (
    scope: string,
    todoId: string | undefined,
    todos?: TodoItem[]
  ) => {
    if (!todoId) return null;
    const directKey = `${scope}:${todoId.trim()}`;
    if (todoMeta.has(directKey) || todoNodes.has(directKey)) {
      return directKey;
    }
    const matchedTodo = (todos ?? todosByScope.get(scope) ?? []).find((todo) => todo.id === todoId);
    return matchedTodo ? normalizeTodoKey(scope, matchedTodo) : directKey;
  };

  const ensureTodoNode = (todoKey: string, title: string) => {
    const existing = todoNodes.get(todoKey);
    if (existing) return existing;

    const node: Extract<TimelineEvent, { type: 'todo_node' }> = {
      id: `todo-node:${todoKey}`,
      type: 'todo_node',
      title,
      status: 'pending',
    };

    todoNodes.set(todoKey, node);
    events.push(node);
    return node;
  };

  const applyTodoSnapshot = (message: ChatMessage, explicitTodos?: TodoItem[]) => {
    const todos = explicitTodos ?? [];
    if (!todos.length) return;

    hasAnyTodoSnapshot = true;
    const scope = scopeForMessage(message);
    todosByScope.set(scope, todos);

    for (const todo of todos) {
      const todoKey = normalizeTodoKey(scope, todo);
      todoMeta.set(todoKey, { title: todo.title, status: todo.status });
      const existing = todoNodes.get(todoKey);
      if (existing) {
        existing.title = todo.title;
        existing.status = todo.status;
      }
      if (todo.status === 'completed') {
        const completedNode = ensureTodoNode(todoKey, todo.title);
        completedNode.title = todo.title;
        completedNode.status = 'completed';
      }
    }

    const activeTodo =
      todos.find((todo) => todo.status === 'in_progress') ||
      todos.find((todo) => todo.status === 'waiting_approval');
    if (activeTodo) {
      const activeKey = normalizeTodoKey(scope, activeTodo);
      currentTodoKey = activeKey;
      inFinalAnswer = false;
      const activeNode = ensureTodoNode(activeKey, activeTodo.title);
      activeNode.title = activeTodo.title;
      activeNode.status = activeTodo.status === 'waiting_approval' ? 'completed' : activeTodo.status;
      return;
    }

    currentTodoKey = null;
    inFinalAnswer = true;
  };

  for (let messageIndex = 0; messageIndex < messages.length; messageIndex += 1) {
    const message = messages[messageIndex];

    if (message.role === 'user') {
      events.push({
        id: `user:${messageIndex}`,
        type: 'user_message',
        messageIndex,
        text: message.text,
        sticky: messageIndex === pinnedUserIndex,
      });
      continue;
    }

    const frames = message.taskSnapshots ?? [];

    let lastFrameText = '';
    let lastFrameReasoning = '';

    if (!frames.length) {
      if (message.reasoning?.trim()) {
        events.push({
          id: `thinking:${messageIndex}:fallback`,
          type: 'thinking',
          text: message.reasoning,
          indent: !inFinalAnswer && currentTodoKey !== null,
        });
      }

      if (message.text.trim()) {
        events.push({
          id: `text:${scopeForMessage(message)}:${messageIndex}:fallback`,
          type: 'markdown_text',
          messageIndex,
          text: message.text,
          indent: !inFinalAnswer && currentTodoKey !== null,
        });
      }
      continue;
    }

    frames.forEach((frame, frameIndex) => {
      if (frame.kind === 'write_todos') {
        applyTodoSnapshot(message, frame.todos);
        return;
      }

      if (frame.kind === 'thinking') {
        const nextReasoning = frame.reasoning?.trim()
          ? getIncrementalChunk(lastFrameReasoning, frame.reasoning)
          : '';
        if (!nextReasoning.trim()) return;
        if (!inFinalAnswer && currentTodoKey) {
          const meta = todoMeta.get(currentTodoKey);
          if (meta) {
            const node = ensureTodoNode(currentTodoKey, meta.title);
            node.title = meta.title;
            node.status = meta.status;
          }
        }
        events.push({
          id: `thinking:${messageIndex}:${frameIndex}`,
          type: 'thinking',
          text: nextReasoning,
          indent: !inFinalAnswer && currentTodoKey !== null,
        });
        lastFrameReasoning = frame.reasoning ?? lastFrameReasoning;
        return;
      }

      if (frame.kind === 'tool_call' || frame.kind === 'tool_result') {
        const step = frame.toolStep;
        if (!step || step.toolName === 'write_todo') return;
        const scope = scopeForMessage(message);
        const stepKey = `${scope}:${step.id}`;
        const parentKey = resolveTodoKeyById(scope, step.parentTodoId, todosByScope.get(scope)) || currentTodoKey;
        if (parentKey) {
          const meta = todoMeta.get(parentKey);
          const node = ensureTodoNode(parentKey, meta?.title || step.summary);
          if (meta) {
            node.title = meta.title;
            node.status = meta.status;
          } else {
            node.title = step.summary;
          }
        }

        const existingStepEvent = toolStepEvents.get(stepKey);
        if (existingStepEvent) {
          existingStepEvent.step = step;
          existingStepEvent.indent = !!parentKey;
          return;
        }

        const nextEvent: Extract<TimelineEvent, { type: 'tool_step' }> = {
          id: `tool:${stepKey}`,
          type: 'tool_step',
          messageIndex,
          step,
          indent: !!parentKey,
        };
        toolStepEvents.set(stepKey, nextEvent);
        events.push(nextEvent);
        return;
      }

      if (frame.kind === 'approval') {
        const approval = frame.approvalRequest;
        if (!approval) return;
        const scope = scopeForMessage(message);
        const approvalKey = `${scope}:${approval.id}`;

        if (currentTodoKey) {
          const meta = todoMeta.get(currentTodoKey);
          const node = ensureTodoNode(currentTodoKey, meta?.title || approval.title);
          if (meta) {
            node.title = meta.title;
            node.status = meta.status;
          }
        }

        const indent = currentTodoKey !== null;
        const existingApprovalEvent = approvalEvents.get(approvalKey);
        if (existingApprovalEvent) {
          existingApprovalEvent.approval = approval;
          existingApprovalEvent.indent = indent;
          return;
        }

        const nextEvent: Extract<TimelineEvent, { type: 'approval' }> = {
          id: `approval:${approvalKey}`,
          type: 'approval',
          messageIndex,
          approval,
          indent,
        };
        approvalEvents.set(approvalKey, nextEvent);
        events.push(nextEvent);
        return;
      }

      if (frame.kind === 'text') {
        const nextText = frame.text
          ? getIncrementalChunk(lastFrameText, frame.text)
          : '';
        if (!nextText.trim()) return;
        if (!inFinalAnswer && currentTodoKey) {
          const meta = todoMeta.get(currentTodoKey);
          if (meta) {
            const node = ensureTodoNode(currentTodoKey, meta.title);
            node.title = meta.title;
            node.status = meta.status;
          }
        }
        events.push({
          id: `text:${scopeForMessage(message)}:${messageIndex}:${frameIndex}`,
          type: 'markdown_text',
          messageIndex,
          text: nextText,
          indent: !inFinalAnswer && currentTodoKey !== null,
        });
        lastFrameText = frame.text ?? lastFrameText;
      }
    });
  }

  if (
    isStreaming &&
    lastAiMessage?.role === 'ai' &&
    !lastAiHasVisibleResponse &&
    !(lastAiMessage.text || '').trim()
  ) {
    events.push({
      id: 'typing-indicator',
      type: 'typing',
      indent: hasAnyTodoSnapshot && currentTodoKey !== null && !inFinalAnswer,
    });
  }

  return events;
};

export const HierarchicalTaskView: React.FC<HierarchicalTaskViewProps> = ({
  messages,
  isStreaming,
  renderMarkdown,
  copiedActive,
  appliedActive,
  onCopy,
  onApply,
  onSuggestionClick,
  onApprovalAction,
}) => {
  const events = useMemo(() => buildEventTimeline(messages, isStreaming), [messages, isStreaming]);
  const renderableGroups = useMemo(() => {
    const groups: Array<
      | { id: string; type: 'task_group'; title: string; status: TodoItem['status']; children: TimelineEvent[] }
      | { id: string; type: 'standalone'; event: Exclude<TimelineEvent, { type: 'todo_node' }> }
    > = [];

    let index = 0;
    while (index < events.length) {
      const event = events[index];
      if (event.type !== 'todo_node') {
        groups.push({ id: event.id, type: 'standalone', event });
        index += 1;
        continue;
      }

      const children: TimelineEvent[] = [];
      index += 1;
      while (index < events.length) {
        const nextEvent = events[index];
        if (nextEvent.type === 'todo_node') break;
        if ('indent' in nextEvent && nextEvent.indent) {
          children.push(nextEvent);
          index += 1;
          continue;
        }
        break;
      }

      groups.push({
        id: event.id,
        type: 'task_group',
        title: event.title,
        status: event.status,
        children,
      });
    }

    return groups;
  }, [events]);

  const latestAiMessageIndex = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index]?.role === 'ai') return index;
    }
    return -1;
  }, [messages]);

  const latestAiText = latestAiMessageIndex >= 0 ? messages[latestAiMessageIndex]?.text || '' : '';
  const allAiText = useMemo(
    () =>
      messages
        .filter((message) => message.role === 'ai')
        .map((message) => message.text.trim())
        .filter(Boolean)
        .join('\n\n'),
    [messages]
  );
  const latestSuggestions = latestAiMessageIndex >= 0 ? messages[latestAiMessageIndex]?.suggestedQuestions ?? [] : [];
  const showActions = !isStreaming && latestAiMessageIndex >= 0 && latestAiText.trim().length > 0;

  const renderEventContent = (event: Exclude<TimelineEvent, { type: 'todo_node' }>) => {
    if (event.type === 'user_message') {
      return (
        <div
          style={{
            position: event.sticky ? 'sticky' : 'relative',
            top: event.sticky ? `${PINNED_USER_TOP_OFFSET}px` : undefined,
            zIndex: event.sticky ? 2 : undefined,
            display: 'flex',
            justifyContent: 'flex-end',
            paddingBottom: event.sticky ? 12 : 0,
            marginBottom: event.sticky ? 8 : 0,
            background: event.sticky ? 'linear-gradient(180deg, rgba(255,255,255,1) 0%, rgba(255,255,255,0.98) 75%, rgba(255,255,255,0) 100%)' : 'transparent',
          }}
        >
          <div
            className="chat-bubble-user"
            style={{
              maxWidth: '72%',
              padding: '10px 14px',
              borderRadius: 12,
              borderBottomRightRadius: 4,
              background: '#18181B',
              color: '#fff',
              fontSize: 13,
              lineHeight: 1.6,
              whiteSpace: 'pre-wrap',
              boxShadow: event.sticky ? '0 4px 14px rgba(0,0,0,0.08)' : 'none',
            }}
          >
            {event.text}
          </div>
        </div>
      );
    }

    if (event.type === 'markdown_text') {
      return (
        <div
          className="markdown-content"
          dangerouslySetInnerHTML={renderMarkdown(event.text)}
        />
      );
    }

    if (event.type === 'thinking') {
      return <ThinkingBlock content={event.text} isStreaming={isStreaming} defaultExpanded={false} renderMarkdown={renderMarkdown} />;
    }

    if (event.type === 'tool_step') {
      return (
        <ToolStep
          toolName={event.step.toolName}
          input={event.step.input || ''}
          output={event.step.output}
          status={event.step.status}
        />
      );
    }

    if (event.type === 'approval') {
      if (event.approval.kind === 'content_apply') {
        return null;
      }
      return (
        <ApprovalCard
          approval={event.approval}
          onAccept={(approval) => onApprovalAction(event.messageIndex, approval, 'accepted')}
          onReject={(approval) => onApprovalAction(event.messageIndex, approval, 'rejected')}
        />
      );
    }

    return <TypingIndicator />;
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        minHeight: isStreaming ? `${PINNED_REPLY_RESERVE_HEIGHT}px` : undefined,
      }}
    >
      {renderableGroups.map((group, groupIndex) => {
        if (group.type === 'standalone') {
          return <div key={group.id}>{renderEventContent(group.event)}</div>;
        }

        const taskStatus =
          group.status === 'waiting_approval'
            ? 'completed'
            : group.status === 'completed'
              ? 'completed'
              : group.status === 'failed'
                ? 'failed'
                : group.status === 'in_progress'
                  ? 'in_progress'
                  : 'pending';

        return (
          <TaskCard
            key={group.id}
            title={group.title}
            status={taskStatus}
            isExpanded
            isLast={groupIndex === renderableGroups.length - 1}
          >
            {group.children.map((event) => (
              <div key={event.id}>{renderEventContent(event as Exclude<TimelineEvent, { type: 'todo_node' }>)}</div>
            ))}
          </TaskCard>
        );
      })}

      {showActions && (
        <div style={{ display: 'flex', gap: 4, opacity: 0.7 }}>
          <button
            onClick={() => onCopy(allAiText || latestAiText, latestAiMessageIndex)}
            title="复制"
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 24, height: 24, background: 'transparent', border: 'none', cursor: 'pointer', color: copiedActive ? 'var(--c-success)' : 'var(--c-fg-muted)', borderRadius: 4 }}
          >
            {copiedActive ? (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
            )}
          </button>
          <button
            onClick={() => onApply(latestAiText, latestAiMessageIndex)}
            title="应用到编辑器"
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 24, height: 24, background: 'transparent', border: 'none', cursor: 'pointer', color: appliedActive ? 'var(--c-success)' : 'var(--c-fg-muted)', borderRadius: 4 }}
          >
            {appliedActive ? (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 5v14M5 12h14" />
              </svg>
            )}
          </button>
        </div>
      )}

      {!isStreaming && latestSuggestions.length > 0 && (
        <div style={{ marginTop: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--c-fg-muted)', marginBottom: 8 }}>
            <span>💡</span>
            <span>你可能想继续问：</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {latestSuggestions.map((question, index) => (
              <button
                key={`${question}-${index}`}
                onClick={() => onSuggestionClick(question)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '6px 8px',
                  borderRadius: 6,
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--c-fg-muted)',
                  fontSize: 13,
                  cursor: 'pointer',
                  textAlign: 'left',
                  width: 'fit-content',
                  transition: 'all 0.2s',
                }}
                onMouseEnter={(event) => {
                  event.currentTarget.style.color = 'var(--c-fg)';
                  event.currentTarget.style.background = 'var(--c-elevated)';
                }}
                onMouseLeave={(event) => {
                  event.currentTarget.style.color = 'var(--c-fg-muted)';
                  event.currentTarget.style.background = 'transparent';
                }}
              >
                <span>{question}</span>
                <span style={{ color: 'var(--c-fg-subtle)' }}>→</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
