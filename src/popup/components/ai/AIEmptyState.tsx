/**
 * AIEmptyState - 空状态首页
 *
 * DeepTutor 风格的无消息引导页
 * 包含：中心大标题、次级描述、建议问题按钮
 */

import React from 'react';

interface AIEmptyStateProps {
  onSuggestionClick?: (suggestion: string) => void;
}

const DEFAULT_SUGGESTIONS = [
  { label: '帮我润色文案', icon: '✍️' },
  { label: '搜索相关资料', icon: '🔍' },
  { label: '新建创作文件', icon: '📄' },
  { label: '发布到平台', icon: '🚀' },
  { label: '规划任务清单', icon: '📋' },
  { label: '改写为不同风格', icon: '✨' },
];

export const AIEmptyState: React.FC<AIEmptyStateProps> = ({
  onSuggestionClick,
}) => {
  return (
    <div
      style={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 32,
        textAlign: 'center',
      }}
    >
      {/* Mascot Icon */}
      <div
        style={{
          width: 72,
          height: 72,
          borderRadius: '50%',
          background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: 28,
          boxShadow: '0 8px 32px rgba(102, 126, 234, 0.35)',
          fontSize: 32,
        }}
      >
        🤖
      </div>

      {/* Title */}
      <h1
        style={{
          fontFamily: 'Georgia, serif',
          fontSize: 28,
          fontWeight: 500,
          color: 'var(--c-fg)',
          margin: '0 0 12px 0',
          letterSpacing: '-0.01em',
          lineHeight: 1.3,
        }}
      >
        有什么我可以帮你的？
      </h1>

      {/* Description */}
      <p
        style={{
          fontSize: 15,
          color: 'var(--c-fg-muted)',
          margin: 0,
          lineHeight: 1.6,
          maxWidth: 320,
        }}
      >
        我可以帮助你进行内容创作、平台分发、本地文件管理等操作
      </p>

      {/* Divider */}
      <div
        style={{
          width: 40,
          height: 2,
          background: 'var(--c-border)',
          borderRadius: 1,
          margin: '28px 0',
        }}
      />

      {/* Suggestions Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, 1fr)',
          gap: 10,
          maxWidth: 360,
          width: '100%',
        }}
      >
        {DEFAULT_SUGGESTIONS.map(({ label, icon }) => (
          <button
            key={label}
            onClick={() => onSuggestionClick?.(label)}
            style={{
              padding: '14px 16px',
              borderRadius: 12,
              border: '1px solid var(--c-border)',
              background: 'var(--c-surface)',
              color: 'var(--c-fg)',
              fontSize: 13,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              transition: 'border-color 0.15s, background 0.15s, transform 0.1s',
              textAlign: 'left',
            }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--c-fg-muted)';
              (e.currentTarget as HTMLButtonElement).style.background = 'var(--c-elevated)';
              (e.currentTarget as HTMLButtonElement).style.transform = 'translateY(-1px)';
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--c-border)';
              (e.currentTarget as HTMLButtonElement).style.background = 'var(--c-surface)';
              (e.currentTarget as HTMLButtonElement).style.transform = 'translateY(0)';
            }}
          >
            <span style={{ fontSize: 18 }}>{icon}</span>
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* Hint */}
      <p
        style={{
          marginTop: 24,
          fontSize: 11,
          color: 'var(--c-fg-subtle)',
        }}
      >
        点击建议或直接输入你的问题
      </p>
    </div>
  );
};
