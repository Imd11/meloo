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
  <div className="flex border-b border-gray-200 px-4">
    {TABS.map(({ type, label }) => (
      <button
        key={type}
        onClick={() => onChange(type)}
        className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
          value === type
            ? 'border-indigo-600 text-indigo-600'
            : 'border-transparent text-gray-500 hover:text-gray-700'
        }`}
      >
        {label}
      </button>
    ))}
  </div>
);
