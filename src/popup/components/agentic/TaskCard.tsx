import React from 'react';
import type { TodoStatus } from '../../lib/chatDB';
import {
  CheckCircleIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CircleIcon,
  LoaderIcon,
  XCircleIcon,
} from './icons';

interface TaskCardProps {
  title: string;
  status: TodoStatus;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  children: React.ReactNode;
  isLast?: boolean;
}

const STATUS_META: Record<TodoStatus, { icon: React.ReactNode; color: string }> = {
  pending: { icon: <CircleIcon />, color: '#D4D4D8' },
  in_progress: { icon: <LoaderIcon />, color: '#3B82F6' },
  waiting_approval: { icon: <CheckCircleIcon />, color: '#A1A1AA' },
  completed: { icon: <CheckCircleIcon />, color: '#A1A1AA' },
  failed: { icon: <XCircleIcon />, color: '#EF4444' },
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
  const visuallyCompleted = status === 'completed' || status === 'waiting_approval';

  return (
    <div style={{ position: 'relative', fontFamily: 'inherit' }}>
      <div
        style={{
          position: 'absolute',
          left: 11,
          top: 0,
          width: 1,
          background: '#F4F4F5',
          bottom: isLast ? 'auto' : 0,
          height: isLast ? 24 : '100%',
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
          padding: '4px 0',
          border: 'none',
          background: 'transparent',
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
            background: 'transparent',
            color: meta.color,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{meta.icon}</span>
        </div>

        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '4px 8px',
            borderRadius: 6,
            transition: 'background-color .16s ease',
          }}
          onMouseEnter={(event) => {
            (event.currentTarget as HTMLDivElement).style.background = '#FAFAFA';
          }}
          onMouseLeave={(event) => {
            (event.currentTarget as HTMLDivElement).style.background = 'transparent';
          }}
        >
          <span
            style={{
              flex: 1,
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              fontSize: 14,
              fontWeight: 500,
              letterSpacing: '-0.012em',
              color: visuallyCompleted ? '#71717A' : '#18181B',
              textDecoration: visuallyCompleted ? 'line-through' : 'none',
              textDecorationColor: '#D4D4D8',
              textDecorationThickness: visuallyCompleted ? '1px' : undefined,
            }}
          >
            {title}
          </span>

          <span style={{ color: isExpanded ? '#A1A1AA' : '#D4D4D8', flexShrink: 0 }}>
            {isExpanded ? <ChevronDownIcon /> : <ChevronRightIcon />}
          </span>
        </div>
      </button>

      {isExpanded && (
        <div style={{ overflow: 'hidden' }}>
          <div style={{ display: 'flex', flexDirection: 'column', paddingLeft: 24 }}>{children}</div>
        </div>
      )}
    </div>
  );
};
