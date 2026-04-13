import React from 'react';

interface AIEmptyStateProps {
  onSuggestionClick?: (suggestion: string) => void;
}

const DEFAULT_SUGGESTIONS = [
  { label: '润色当前内容', icon: '✍️' },
  { label: '续写当前内容', icon: '↗' },
  { label: '生成新内容', icon: '+' },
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
        padding: '28px 24px 32px',
        textAlign: 'center',
      }}
    >
      <h1
        style={{
          fontSize: 26,
          fontWeight: 600,
          color: 'var(--c-fg)',
          margin: '0 0 10px 0',
          letterSpacing: '-0.02em',
          lineHeight: 1.3,
        }}
      >
        今天想让 AI 帮你做什么？
      </h1>

      <p
        style={{
          fontSize: 14,
          color: 'var(--c-fg-muted)',
          margin: 0,
          lineHeight: 1.6,
          maxWidth: 300,
        }}
      >
        从一个动作开始，或者直接在下面输入你的问题
      </p>

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          maxWidth: 320,
          width: '100%',
          marginTop: 26,
        }}
      >
        {DEFAULT_SUGGESTIONS.map(({ label, icon }) => (
          <button
            key={label}
            onClick={() => onSuggestionClick?.(label)}
            style={{
              padding: '14px 16px',
              borderRadius: 14,
              border: '1px solid var(--c-border)',
              background: 'color-mix(in srgb, var(--c-canvas) 94%, transparent)',
              color: 'var(--c-fg)',
              fontSize: 14,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              transition: 'border-color 0.15s, background 0.15s, transform 0.1s',
              textAlign: 'left',
              width: '100%',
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
            <span
              style={{
                width: 20,
                textAlign: 'center',
                fontSize: 17,
                color: 'var(--c-fg-muted)',
                flexShrink: 0,
              }}
            >
              {icon}
            </span>
            <span style={{ flex: 1 }}>{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
};
