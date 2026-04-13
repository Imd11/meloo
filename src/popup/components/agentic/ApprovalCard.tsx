import React from 'react';
import type { AgentApprovalRequest } from '../../lib/agentRuntime';

interface ApprovalCardProps {
  approval: AgentApprovalRequest;
  onAccept: (approval: AgentApprovalRequest) => void;
  onReject: (approval: AgentApprovalRequest) => void;
}

const STATUS_META = {
  pending: {
    label: '待确认',
    color: 'var(--c-link)',
    background: 'color-mix(in srgb, var(--c-link) 7%, var(--c-surface))',
  },
  accepted: {
    label: '已接受',
    color: 'var(--c-success)',
    background: 'color-mix(in srgb, var(--c-success) 6%, var(--c-surface))',
  },
  rejected: {
    label: '已拒绝',
    color: 'var(--c-danger)',
    background: 'color-mix(in srgb, var(--c-danger) 6%, var(--c-surface))',
  },
} as const;

export const ApprovalCard: React.FC<ApprovalCardProps> = ({ approval, onAccept, onReject }) => {
  const statusMeta = STATUS_META[approval.status];
  const isInsertAtCursor = approval.payload.applyMode === 'insert_at_cursor';
  const titleChanged = typeof approval.payload.title === 'string' && approval.payload.title.trim().length > 0;
  const contentLength = approval.payload.content?.length ?? 0;
  const primaryActionLabel = approval.kind === 'content_apply' && approval.status === 'pending' ? '审阅修改' : '接受';

  if (isInsertAtCursor) {
    return (
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 10px',
          borderRadius: 12,
          border: '1px solid color-mix(in srgb, var(--c-border) 74%, transparent)',
          background: 'color-mix(in srgb, var(--c-canvas) 88%, transparent)',
          width: 'fit-content',
          maxWidth: '100%',
        }}
      >
        <button
          type="button"
          disabled={approval.status !== 'pending'}
          onClick={() => onAccept(approval)}
          style={{
            padding: '8px 14px',
            borderRadius: 999,
            border: '1px solid color-mix(in srgb, var(--c-border) 74%, transparent)',
            background: approval.status === 'pending' ? 'var(--c-fg)' : 'var(--c-elevated)',
            color: approval.status === 'pending' ? 'var(--c-canvas)' : 'var(--c-fg-subtle)',
            cursor: approval.status === 'pending' ? 'pointer' : 'default',
            fontSize: 12.5,
            fontWeight: 600,
            whiteSpace: 'nowrap',
          }}
        >
          {approval.status === 'accepted' ? '已填入编辑区' : '填入编辑区'}
        </button>
      </div>
    );
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        padding: '12px 14px',
        borderRadius: 12,
        border: '1px solid color-mix(in srgb, var(--c-border) 74%, transparent)',
        background: statusMeta.background,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--c-fg)' }}>{approval.title}</div>
          <div style={{ fontSize: 12.5, lineHeight: 1.6, color: 'var(--c-fg-muted)' }}>{approval.summary}</div>
        </div>
        <span
          style={{
            flexShrink: 0,
            fontSize: 11,
            fontWeight: 600,
            color: statusMeta.color,
            padding: '4px 8px',
            borderRadius: 999,
            background: 'color-mix(in srgb, var(--c-canvas) 82%, transparent)',
          }}
        >
          {statusMeta.label}
        </span>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {titleChanged && (
          <span
            style={{
              fontSize: 11.5,
              color: 'var(--c-fg-muted)',
              padding: '4px 8px',
              borderRadius: 999,
              background: 'color-mix(in srgb, var(--c-canvas) 88%, transparent)',
            }}
          >
            含标题修改
          </span>
        )}
        {contentLength > 0 && (
          <span
            style={{
              fontSize: 11.5,
              color: 'var(--c-fg-muted)',
              padding: '4px 8px',
              borderRadius: 999,
              background: 'color-mix(in srgb, var(--c-canvas) 88%, transparent)',
            }}
          >
            正文 {contentLength} 字
          </span>
        )}
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <button
          type="button"
          disabled={approval.status !== 'pending'}
          onClick={() => onAccept(approval)}
          style={{
            flex: 1,
            padding: '9px 0',
            borderRadius: 10,
            border: '1px solid color-mix(in srgb, var(--c-border) 74%, transparent)',
            background: approval.status === 'pending' ? 'var(--c-fg)' : 'var(--c-elevated)',
            color: approval.status === 'pending' ? 'var(--c-canvas)' : 'var(--c-fg-subtle)',
            cursor: approval.status === 'pending' ? 'pointer' : 'default',
            fontSize: 12.5,
            fontWeight: 600,
          }}
        >
          {primaryActionLabel}
        </button>
        <button
          type="button"
          disabled={approval.status !== 'pending'}
          onClick={() => onReject(approval)}
          style={{
            flex: 1,
            padding: '9px 0',
            borderRadius: 10,
            border: '1px solid color-mix(in srgb, var(--c-border) 74%, transparent)',
            background: 'var(--c-canvas)',
            color: approval.status === 'pending' ? 'var(--c-fg)' : 'var(--c-fg-subtle)',
            cursor: approval.status === 'pending' ? 'pointer' : 'default',
            fontSize: 12.5,
            fontWeight: 600,
          }}
        >
          拒绝
        </button>
      </div>
    </div>
  );
};
