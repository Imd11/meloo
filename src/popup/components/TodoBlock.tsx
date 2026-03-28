import React, { useMemo, useState } from 'react';
import type { TodoItem, ToolStepRecord } from '../lib/chatDB';
import { TaskCard } from './agentic/TaskCard';
import { ToolStep } from './agentic/ToolStep';

interface TodoBlockProps {
  todos: TodoItem[];
  toolSteps?: ToolStepRecord[];
}

export const TodoBlock: React.FC<TodoBlockProps> = ({ todos, toolSteps = [] }) => {
  const [expandedIds, setExpandedIds] = useState<string[]>([]);

  const groupedTools = useMemo(() => {
    const groups = new Map<string, ToolStepRecord[]>();
    for (const todo of todos) groups.set(todo.id, []);
    for (const step of toolSteps) {
      const parentId = step.parentTodoId || step.id;
      if (!groups.has(parentId)) groups.set(parentId, []);
      groups.get(parentId)?.push(step);
    }
    return groups;
  }, [todos, toolSteps]);

  const completedCount = todos.filter(
    (todo) => todo.status === 'completed' || todo.status === 'waiting_approval'
  ).length;

  if (!todos.length) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingBottom: 1 }}>
        <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--c-fg-muted)', letterSpacing: '0.01em' }}>执行计划</span>
        <span style={{ fontSize: 11.5, color: 'var(--c-fg-subtle)' }}>
          {completedCount}/{todos.length}
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {todos.map((todo, index) => {
          const tools = groupedTools.get(todo.id) ?? [];
          const expanded =
            expandedIds.includes(todo.id) || todo.status === 'in_progress' || todo.status === 'failed';

          return (
            <TaskCard
              key={todo.id}
              title={todo.title}
              status={todo.status}
              isExpanded={expanded}
              onToggleExpand={() => {
                setExpandedIds((prev) =>
                  prev.includes(todo.id) ? prev.filter((id) => id !== todo.id) : [...prev, todo.id]
                );
              }}
              isLast={index === todos.length - 1}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingTop: 1 }}>
                {tools.length === 0 ? (
                  <div style={{ padding: '3px 0 5px 8px', fontSize: 11.5, color: 'var(--c-fg-subtle)' }}>
                    暂无工具调用
                  </div>
                ) : (
                  tools.map((tool) => (
                    <ToolStep
                      key={tool.id}
                      toolName={tool.toolName}
                      input={tool.input || ''}
                      output={tool.output}
                      status={tool.status}
                    />
                  ))
                )}
              </div>
            </TaskCard>
          );
        })}
      </div>
    </div>
  );
};
