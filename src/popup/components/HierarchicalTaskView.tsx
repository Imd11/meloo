import React, { useMemo } from 'react';
import type { ChatMessage, TodoItem, ToolStepRecord, TaskSnapshot } from '../lib/chatDB';
import type { AgentApprovalRequest } from '../lib/agentRuntime';
import { ApprovalCard } from './agentic/ApprovalCard';
import { ToolStep } from './agentic/ToolStep';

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

const PINNED_USER_TOP_OFFSET = 12;
const PINNED_REPLY_RESERVE_HEIGHT = 180;

const isTodoControlText = (text: string) =>
  /^已写入\s+\d+\s+个任务[:：]?/i.test(text.trim());

const stripTodoControlBlock = (text: string) =>
  text.replace(/^已写入\s+\d+\s+个任务[:：][\s\S]*?(?:\n{2,}|$)/i, '').trim();

const TypingIndicator: React.FC = () => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 0' }}>
    <div style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--c-fg-muted)', animation: 'typingDot 1s infinite ease-in-out', animationDelay: '0s' }} />
    <div style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--c-fg-muted)', animation: 'typingDot 1s infinite ease-in-out', animationDelay: '0.2s' }} />
    <div style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--c-fg-muted)', animation: 'typingDot 1s infinite ease-in-out', animationDelay: '0.4s' }} />
  </div>
);

const ThinkingBlock: React.FC<{ text: string }> = ({ text }) => (
  <div
    style={{
      fontSize: 12.5,
      lineHeight: 1.7,
      color: 'var(--c-fg-muted)',
      fontStyle: 'italic',
      whiteSpace: 'pre-wrap',
      borderLeft: '1px dashed var(--c-border)',
      paddingLeft: 10,
      margin: '2px 0',
    }}
  >
    {text}
  </div>
);

const STATUS_META: Record<TodoItem['status'], { color: string; titleColor: string; mode: 'ring' | 'done' | 'failed' | 'pending' | 'approval' }> = {
  pending: {
    color: 'color-mix(in srgb, var(--c-fg-muted) 60%, var(--c-fg-subtle))',
    titleColor: 'var(--c-fg-muted)',
    mode: 'pending',
  },
  in_progress: {
    color: 'var(--c-link)',
    titleColor: 'var(--c-fg)',
    mode: 'ring',
  },
  waiting_approval: {
    color: 'var(--c-link)',
    titleColor: 'var(--c-fg)',
    mode: 'approval',
  },
  completed: {
    color: 'color-mix(in srgb, var(--c-fg-muted) 72%, var(--c-fg-subtle))',
    titleColor: 'var(--c-fg-muted)',
    mode: 'done',
  },
  failed: {
    color: 'var(--c-danger)',
    titleColor: 'var(--c-fg)',
    mode: 'failed',
  },
};

const TodoNodeRow: React.FC<{ title: string; status: TodoItem['status'] }> = ({ title, status }) => {
  const meta = STATUS_META[status];

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '2px 0' }}>
      <div style={{ width: 16, height: 16, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: meta.color }}>
        {meta.mode === 'done' ? (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
            <circle cx="12" cy="12" r="8" />
            <path d="M8 12.5l2.5 2.5L16 9.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : meta.mode === 'failed' ? (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
            <circle cx="12" cy="12" r="8" />
            <path d="M9 9l6 6M15 9l-6 6" strokeLinecap="round" />
          </svg>
        ) : meta.mode === 'approval' ? (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="8" />
            <path d="M12 8v4l3 2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : meta.mode === 'ring' ? (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" style={{ animation: 'cs-agent-spin 1s linear infinite' }}>
            <path d="M12 3a9 9 0 1 0 9 9" strokeLinecap="round" />
            <path d="M12 1.5v3" strokeLinecap="round" />
          </svg>
        ) : (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="8" />
          </svg>
        )}
      </div>
      <span
        style={{
          fontSize: 13.5,
          fontWeight: 600,
          color: meta.titleColor,
          textDecoration: status === 'completed' ? 'line-through' : 'none',
          textDecorationColor: 'color-mix(in srgb, var(--c-border) 72%, transparent)',
          letterSpacing: '-0.012em',
        }}
      >
        {title}
      </span>
    </div>
  );
};

const normalizeTodosForMessage = (message: ChatMessage): TodoItem[] => {
  const todos = message.todos ?? [];
  const toolSteps = message.toolSteps ?? [];
  const todoIndex = new Map(todos.map((todo, index) => [todo.id, index]));
  const lastToolStatusByTodo = new Map<string, ToolStepRecord['status']>();
  let highestTouchedIndex = -1;

  for (const step of toolSteps) {
    if (step.toolName === 'write_todo') continue;
    const parentId = step.parentTodoId || step.id;
    lastToolStatusByTodo.set(parentId, step.status);
    const todoPosition = todoIndex.get(parentId);
    if (typeof todoPosition === 'number') {
      highestTouchedIndex = Math.max(highestTouchedIndex, todoPosition);
    }
  }

  todos.forEach((todo, index) => {
    if (todo.status !== 'pending') {
      highestTouchedIndex = Math.max(highestTouchedIndex, index);
    }
  });

  return todos.map((todo, index) => {
    const stepStatus = lastToolStatusByTodo.get(todo.id);
    if (stepStatus === 'complete') {
      return { ...todo, status: 'completed' as const };
    }
    if (stepStatus === 'running') {
      return { ...todo, status: 'in_progress' as const };
    }
    if (stepStatus === 'waiting_approval') {
      return { ...todo, status: 'waiting_approval' as const };
    }
    if (stepStatus === 'error') {
      return { ...todo, status: 'failed' as const };
    }
    if ((todo.status === 'pending' || todo.status === 'in_progress') && index < highestTouchedIndex) {
      return { ...todo, status: 'completed' as const };
    }
    return todo;
  });
};

const buildEventTimeline = (messages: ChatMessage[], isStreaming: boolean): TimelineEvent[] => {
  const events: TimelineEvent[] = [];
  const todoNodes = new Map<string, Extract<TimelineEvent, { type: 'todo_node' }>>();
  const todoMeta = new Map<string, { title: string; status: TodoItem['status'] }>();
  const seenToolSteps = new Set<string>();
  const seenApprovals = new Set<string>();

  let currentTodoKey: string | null = null;
  let inFinalAnswer = false;
  let hasAnyTodoSnapshot = false;

  const lastMessageIndex = messages.length - 1;
  const pinnedUserIndex =
    isStreaming &&
    messages[lastMessageIndex]?.role === 'ai' &&
    messages[lastMessageIndex - 1]?.role === 'user'
      ? lastMessageIndex - 1
      : -1;

  const scopeForMessage = (message: ChatMessage) =>
    message.agentTaskId || 'conversation';

  const normalizeTodoKey = (scope: string, todo: Pick<TodoItem, 'id' | 'title'>) =>
    `${scope}:${(todo.id || todo.title).trim()}`;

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

  const applyTodoSnapshot = (message: ChatMessage) => {
    const todos = normalizeTodosForMessage(message);
    if (!todos.length) return;

    hasAnyTodoSnapshot = true;
    const scope = scopeForMessage(message);

    for (const todo of todos) {
      const todoKey = normalizeTodoKey(scope, todo);
      todoMeta.set(todoKey, { title: todo.title, status: todo.status });
      const existing = todoNodes.get(todoKey);
      if (existing) {
        existing.title = todo.title;
        existing.status = todo.status;
      }
    }

    const activeTodo = todos.find((todo) => todo.status === 'waiting_approval') || todos.find((todo) => todo.status === 'in_progress');
    if (activeTodo) {
      const activeKey = normalizeTodoKey(scope, activeTodo);
      currentTodoKey = activeKey;
      inFinalAnswer = false;
      const activeNode = ensureTodoNode(activeKey, activeTodo.title);
      activeNode.title = activeTodo.title;
      activeNode.status = activeTodo.status;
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

    const frames: Array<Pick<ChatMessage, 'text' | 'reasoning' | 'todos' | 'toolSteps' | 'approvalRequests'>> =
      message.taskSnapshots?.length
        ? message.taskSnapshots
        : [
            {
              text: message.text,
              reasoning: message.reasoning,
              todos: message.todos,
              toolSteps: message.toolSteps,
              approvalRequests: message.approvalRequests,
            } satisfies TaskSnapshot,
          ];

    let lastFrameText = '';
    let lastFrameReasoning = '';

    frames.forEach((frame, frameIndex) => {
      const frameMessage: ChatMessage = {
        ...message,
        text: frame.text ?? '',
        reasoning: frame.reasoning,
        todos: frame.todos,
        toolSteps: frame.toolSteps,
        approvalRequests: frame.approvalRequests,
      };

      applyTodoSnapshot(frameMessage);

      if (frameMessage.reasoning?.trim() && frameMessage.reasoning !== lastFrameReasoning) {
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
          text: frameMessage.reasoning,
          indent: !inFinalAnswer && currentTodoKey !== null,
        });
        lastFrameReasoning = frameMessage.reasoning;
      }

      const messageHasTodos = (frameMessage.todos?.length ?? 0) > 0;
      const controlTextHidden =
        !!frameMessage.text &&
        messageHasTodos &&
        (frameMessage.toolSteps?.filter((step) => step.toolName !== 'write_todo').length ?? 0) === 0 &&
        isTodoControlText(frameMessage.text);
      const sanitizedText = messageHasTodos ? stripTodoControlBlock(frameMessage.text || '') : frameMessage.text;
      const scope = scopeForMessage(frameMessage);

      for (const step of frameMessage.toolSteps ?? []) {
      if (step.toolName === 'write_todo') continue;

      const stepKey = `${scope}:${step.id}`;
      if (seenToolSteps.has(stepKey)) continue;
      seenToolSteps.add(stepKey);

      const parentTodo = frameMessage.todos?.find((todo) => todo.id === step.parentTodoId);
      const parentKey = parentTodo ? normalizeTodoKey(scope, parentTodo) : currentTodoKey;
      if (parentKey) {
        const meta = todoMeta.get(parentKey);
        const node = ensureTodoNode(parentKey, meta?.title || parentTodo?.title || step.summary);
        if (meta) {
          node.title = meta.title;
          node.status = meta.status;
        } else if (parentTodo) {
          node.title = parentTodo.title;
        } else {
          node.title = step.summary;
        }
      }

      events.push({
        id: `tool:${stepKey}`,
        type: 'tool_step',
        messageIndex,
        step,
        indent: !!parentKey,
      });
      }

      for (const approval of frameMessage.approvalRequests ?? []) {
      const approvalKey = `${scope}:${approval.id}`;
      if (seenApprovals.has(approvalKey)) continue;
      seenApprovals.add(approvalKey);

      if (currentTodoKey) {
        const meta = todoMeta.get(currentTodoKey);
        const node = ensureTodoNode(currentTodoKey, meta?.title || approval.title);
        if (meta) {
          node.title = meta.title;
          node.status = meta.status;
        }
      }

      const indent = currentTodoKey !== null;
      events.push({
        id: `approval:${approvalKey}`,
        type: 'approval',
        messageIndex,
        approval,
        indent,
      });
      }

      if (sanitizedText && !controlTextHidden && sanitizedText !== lastFrameText) {
        if (!inFinalAnswer && currentTodoKey) {
          const meta = todoMeta.get(currentTodoKey);
          if (meta) {
            const node = ensureTodoNode(currentTodoKey, meta.title);
            node.title = meta.title;
            node.status = meta.status;
          }
        }
        events.push({
          id: `text:${scope}:${messageIndex}:${frameIndex}`,
          type: 'markdown_text',
          messageIndex,
          text: sanitizedText,
          indent: !inFinalAnswer && currentTodoKey !== null,
        });
        lastFrameText = sanitizedText;
      }
    });
  }

  const lastAiMessage = messages[lastMessageIndex];
  if (
    isStreaming &&
    lastAiMessage?.role === 'ai' &&
    hasAnyTodoSnapshot &&
    !(lastAiMessage.text || '').trim()
  ) {
    events.push({
      id: 'typing-indicator',
      type: 'typing',
      indent: currentTodoKey !== null && !inFinalAnswer,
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

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        minHeight: isStreaming ? `${PINNED_REPLY_RESERVE_HEIGHT}px` : undefined,
      }}
    >
      {events.map((event) => {
        if (event.type === 'todo_node') {
          return <TodoNodeRow key={event.id} title={event.title} status={event.status} />;
        }

        const content = (() => {
          if (event.type === 'user_message') {
            return (
              <div
                className="chat-bubble-user"
                style={{
                  alignSelf: 'flex-end',
                  maxWidth: '85%',
                  padding: '10px 14px',
                  borderRadius: 12,
                  borderBottomRightRadius: 4,
                  background: '#18181B',
                  color: '#fff',
                  fontSize: 13,
                  lineHeight: 1.6,
                  whiteSpace: 'pre-wrap',
                  position: event.sticky ? 'sticky' : 'relative',
                  top: event.sticky ? `${PINNED_USER_TOP_OFFSET}px` : undefined,
                  zIndex: event.sticky ? 2 : undefined,
                }}
              >
                {event.text}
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
            return <ThinkingBlock text={event.text} />;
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
            return (
              <ApprovalCard
                approval={event.approval}
                onAccept={(approval) => onApprovalAction(event.messageIndex, approval, 'accepted')}
                onReject={(approval) => onApprovalAction(event.messageIndex, approval, 'rejected')}
              />
            );
          }

          return <TypingIndicator />;
        })();

        const shouldIndent = 'indent' in event && event.indent;

        if (!shouldIndent) {
          return <div key={event.id}>{content}</div>;
        }

        return (
          <div key={event.id} style={{ display: 'flex', alignItems: 'stretch' }}>
            <div style={{ width: 16, flexShrink: 0, display: 'flex', justifyContent: 'center' }}>
              <div style={{ width: 1, background: 'color-mix(in srgb, var(--c-border) 72%, transparent)' }} />
            </div>
            <div style={{ flex: 1, minWidth: 0, paddingLeft: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {content}
            </div>
          </div>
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
