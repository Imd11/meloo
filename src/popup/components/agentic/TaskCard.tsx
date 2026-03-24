import React from 'react';
import type { TodoStatus } from '../../lib/chatDB';

interface TaskCardProps {
  title: string;
  status: TodoStatus;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  children: React.ReactNode;
  isLast?: boolean;
}

const STATUS_META: Record<TodoStatus, { icon: React.ReactNode; color: string; titleColor: string }> = {
  pending: {
    icon: <circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" strokeWidth="2" />,
    color: 'color-mix(in srgb, var(--c-fg-muted) 55%, var(--c-fg-subtle))',
    titleColor: 'var(--c-fg-muted)',
  },
  in_progress: {
    icon: (
      <>
        <path d="M12 3a9 9 0 1 0 9 9" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M12 1.5v3" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      </>
    ),
    color: 'var(--c-link)',
    titleColor: 'var(--c-fg)',
  },
  waiting_approval: {
    icon: (
      <>
        <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M12 8v4l3 2" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
    color: 'var(--c-link)',
    titleColor: 'var(--c-fg)',
  },
  completed: {
    icon: (
      <>
        <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M8 12.5l2.5 2.5L16 9.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
    color: 'color-mix(in srgb, var(--c-fg-muted) 72%, var(--c-fg-subtle))',
    titleColor: 'var(--c-fg-muted)',
  },
  failed: {
    icon: (
      <>
        <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M9 9l6 6M15 9l-6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      </>
    ),
    color: 'var(--c-danger)',
    titleColor: 'var(--c-fg)',
  },
};

export const TaskCard: React.FC<TaskCardProps> = ({
  title,
  status,
  isExpanded = true,
  onToggleExpand,
  children,
  isLast = false,
}) => {
  const meta = STATUS_META[status];

  return (
    <div style={{ position: 'relative', paddingBottom: isLast ? 0 : 8 }}>
      <div
        style={{
          position: 'absolute',
          left: 11,
          top: 0,
          bottom: isLast ? 'auto' : 0,
          height: isLast ? 24 : '100%',
          width: 1,
          background: 'color-mix(in srgb, var(--c-border) 72%, transparent)',
        }}
      />

      <button
        type="button"
        onClick={onToggleExpand}
        style={{
          position: 'relative',
          zIndex: 1,
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '1px 0',
          background: 'transparent',
          border: 'none',
          textAlign: 'left',
          cursor: onToggleExpand ? 'pointer' : 'default',
        }}
      >
        <div
          style={{
            width: 24,
            height: 24,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            background: 'var(--c-surface)',
            color: meta.color,
          }}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            style={{
              animation: status === 'in_progress' ? 'cs-agent-spin 1s linear infinite' : 'none',
            }}
          >
            {meta.icon}
          </svg>
        </div>

        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '5px 8px',
            borderRadius: 8,
            transition: 'background .14s ease',
          }}
          onMouseEnter={(e) => {
            (e.currentTarget as HTMLDivElement).style.background = 'color-mix(in srgb, var(--c-elevated) 68%, transparent)';
          }}
          onMouseLeave={(e) => {
            (e.currentTarget as HTMLDivElement).style.background = 'transparent';
          }}
        >
          <span
            style={{
              flex: 1,
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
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

          <span style={{ color: 'color-mix(in srgb, var(--c-fg-subtle) 78%, transparent)', flexShrink: 0 }}>
            <svg width="13" height="13" viewBox="0 0 24 24" style={{ transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)', transition: 'transform .18s ease' }}>
              <path d="M9 18l6-6-6-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </div>
      </button>

      {isExpanded && (
        <div style={{ paddingLeft: 24, display: 'flex', flexDirection: 'column', gap: 2 }}>
          {children}
        </div>
      )}
    </div>
  );
};
