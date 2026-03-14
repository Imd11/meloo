import React from 'react';
import type { ContentType } from '@/shared/types';
import { usePlatforms } from '../hooks/usePlatforms';

interface PlatformGridProps {
  contentType: ContentType;
  selected: string[];
  onChange: (ids: string[]) => void;
}

export const PlatformGrid: React.FC<PlatformGridProps> = ({
  contentType,
  selected,
  onChange,
}) => {
  const platforms = usePlatforms(contentType);

  const toggle = (id: string) => {
    if (selected.includes(id)) {
      onChange(selected.filter((s) => s !== id));
    } else {
      onChange([...selected, id]);
    }
  };

  const selectAll = () => {
    onChange(platforms.map((p) => p.id));
  };

  const deselectAll = () => {
    onChange([]);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-gray-700">
          选择平台 ({selected.length}/{platforms.length})
        </span>
        <div className="flex gap-2">
          <button
            onClick={selectAll}
            className="text-xs text-indigo-600 hover:text-indigo-700"
          >
            全选
          </button>
          <button
            onClick={deselectAll}
            className="text-xs text-gray-500 hover:text-gray-700"
          >
            清除
          </button>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-2">
        {platforms.map((platform) => {
          const isSelected = selected.includes(platform.id);
          return (
            <button
              key={platform.id}
              onClick={() => toggle(platform.id)}
              className={`flex flex-col items-center gap-1 p-2 rounded-lg border text-xs
                          transition-colors ${
                            isSelected
                              ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                              : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'
                          }`}
            >
              <div className="w-6 h-6 rounded bg-gray-100 flex items-center justify-center text-[10px] font-bold">
                {platform.name.charAt(0)}
              </div>
              <span className="truncate w-full text-center">{platform.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
