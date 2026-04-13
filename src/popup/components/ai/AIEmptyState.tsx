import React from 'react';
import { useI18n } from '../../i18n';

interface AIEmptyStateProps {
  onSuggestionClick?: (suggestion: string) => void;
}

export const AIEmptyState: React.FC<AIEmptyStateProps> = ({
  onSuggestionClick,
}) => {
  const { t } = useI18n();
  const suggestions = [
    { label: t('ai.empty.suggestion.polish'), icon: '✍️' },
    { label: t('ai.empty.suggestion.continue'), icon: '↗' },
    { label: t('ai.empty.suggestion.generate'), icon: '+' },
  ];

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
        {t('ai.empty.title')}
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
        {t('ai.empty.subtitle')}
      </p>

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          maxWidth: 360,
          width: '100%',
          marginTop: 28,
          alignItems: 'stretch',
        }}
      >
        {suggestions.map(({ label, icon }) => (
          <button
            key={label}
            onClick={() => onSuggestionClick?.(label)}
            style={{
              padding: '12px 14px',
              borderRadius: 12,
              border: 'none',
              background: 'transparent',
              color: 'var(--c-fg)',
              fontSize: 15,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              transition: 'background 0.15s, color 0.15s',
              textAlign: 'left',
              width: '100%',
              fontWeight: 500,
            }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLButtonElement).style.background = 'color-mix(in srgb, var(--c-fg) 6%, transparent)';
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLButtonElement).style.background = 'transparent';
            }}
          >
            <span
              style={{
                width: 22,
                textAlign: 'center',
                fontSize: 18,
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
