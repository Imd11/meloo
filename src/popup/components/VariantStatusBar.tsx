import React from 'react';
import type { PlatformVariantStatus } from '@/shared/adaptationTypes';

interface VariantStatusIndicatorProps {
  status: PlatformVariantStatus;
}

const STATUS_CONFIG: Record<PlatformVariantStatus, { label: string; color: string; bg: string }> = {
  idle: { label: '待生成', color: '#9ca3af', bg: '#f3f4f6' },
  generating: { label: '生成中', color: '#6366f1', bg: '#eef2ff' },
  ready: { label: '已就绪', color: '#10b981', bg: '#d1fae5' },
  warning: { label: '有风险', color: '#f59e0b', bg: '#fef3c7' },
  blocked: { label: '已阻塞', color: '#ef4444', bg: '#fee2e2' },
  stale: { label: '已过期', color: '#f97316', bg: '#ffedd5' },
  edited: { label: '已编辑', color: '#3b82f6', bg: '#dbeafe' },
  locked: { label: '已锁定', color: '#8b5cf6', bg: '#ede9fe' },
  skipped: { label: '已跳过', color: '#9ca3af', bg: '#f3f4f6' },
};

export const VariantStatusIndicator: React.FC<VariantStatusIndicatorProps> = ({ status }) => {
  const config = STATUS_CONFIG[status];
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '2px 8px',
        borderRadius: 20,
        fontSize: 11,
        fontWeight: 500,
        color: config.color,
        background: config.bg,
        whiteSpace: 'nowrap',
      }}
    >
      {config.label}
    </span>
  );
};

interface VariantStatusBarProps {
  variants: Map<string, { status: PlatformVariantStatus }>;
  isGenerating: boolean;
  platformNames?: Record<string, string>;
}

export const VariantStatusBar: React.FC<VariantStatusBarProps> = ({
  variants,
  isGenerating,
  platformNames = {},
}) => {
  const statusCounts = React.useMemo(() => {
    const counts: Record<PlatformVariantStatus, number> = {
      idle: 0, generating: 0, ready: 0, warning: 0,
      blocked: 0, stale: 0, edited: 0, locked: 0, skipped: 0,
    };
    for (const variant of variants.values()) {
      counts[variant.status]++;
    }
    return counts;
  }, [variants]);

  const total = variants.size;

  if (total === 0) {
    return null;
  }

  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      gap: 12,
      padding: '10px 16px',
      background: 'var(--c-elevated)',
      border: '1px solid var(--c-border)',
      borderRadius: 10,
      fontSize: 12,
    }}>
      {isGenerating && (
        <span style={{ color: 'var(--c-fg-muted)' }}>
          正在生成平台版本...
        </span>
      )}

      {!isGenerating && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ color: 'var(--c-fg-muted)' }}>
            {total} 个平台 · 已就绪 {statusCounts.ready} 个
          </span>

          {statusCounts.warning > 0 && (
            <span style={{ color: '#f59e0b' }}>
              · 有风险 {statusCounts.warning}
            </span>
          )}

          {statusCounts.blocked > 0 && (
            <span style={{ color: '#ef4444' }}>
              · 阻塞 {statusCounts.blocked}
            </span>
          )}

          {statusCounts.stale > 0 && (
            <span style={{ color: '#f97316' }}>
              · 已过期 {statusCounts.stale}
            </span>
          )}

          {statusCounts.edited > 0 && (
            <span style={{ color: '#3b82f6' }}>
              · 已编辑 {statusCounts.edited}
            </span>
          )}

          {statusCounts.locked > 0 && (
            <span style={{ color: '#8b5cf6' }}>
              · 已锁定 {statusCounts.locked}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
