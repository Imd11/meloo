import React from 'react';
import type { ContentType } from '@/shared/types';

interface TabSwitcherProps {
  value: ContentType;
  onChange: (type: ContentType) => void;
}

const TABS: { type: ContentType; label: string }[] = [
  { type: 'post', label: '动态' },
  { type: 'article', label: '文章' },
  { type: 'podcast', label: '播客' },
];

export const TabSwitcher: React.FC<TabSwitcherProps> = ({ value, onChange }) => (
  <div
    style={{
      display: 'flex',
      gap: 4,
      padding: 4,
      borderRadius: 10,
      background: 'var(--c-surface)',
      border: '1px solid var(--c-border)',
    }}
  >
    {TABS.map(({ type, label }) => (
      <button
        key={type}
        onClick={() => onChange(type)}
        style={{
          flex: 1,
          padding: '6px 0',
          fontSize: 13,
          fontWeight: 500,
          borderRadius: 7,
          border: 'none',
          cursor: 'pointer',
          transition: 'background .15s, color .15s, box-shadow .15s',
          background: value === type ? 'var(--c-elevated)' : 'transparent',
          color: value === type ? 'var(--c-fg)' : 'var(--c-fg-muted)',
          boxShadow: value === type ? '0 1px 3px var(--c-shadow-sm)' : 'none',
        }}
      >
        {label}
      </button>
    ))}
  </div>
);
