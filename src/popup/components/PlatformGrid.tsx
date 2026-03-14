import React from 'react';
import type { ContentType } from '@/shared/types';
import type { LoginStatus } from '../hooks/usePlatformLoginStatus';
import { usePlatforms } from '../hooks/usePlatforms';

interface PlatformGridProps {
  contentType: ContentType;
  selected: string[];
  onChange: (ids: string[]) => void;
  loginStatuses: Map<string, LoginStatus>;
}

const StatusDot: React.FC<{ status: LoginStatus }> = ({ status }) => {
  if (status === 'checking') {
    return (
      <span className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-gray-300 animate-pulse" />
    );
  }
  return (
    <span
      className={`absolute top-1 right-1 w-2.5 h-2.5 rounded-full border border-white ${
        status === 'connected' ? 'bg-green-500' : 'bg-gray-300'
      }`}
    />
  );
};

export const PlatformGrid: React.FC<PlatformGridProps> = ({
  contentType,
  selected,
  onChange,
  loginStatuses,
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

  const selectConnected = () => {
    onChange(
      platforms
        .filter((p) => loginStatuses.get(p.id) === 'connected')
        .map((p) => p.id)
    );
  };

  const deselectAll = () => {
    onChange([]);
  };

  const connectedCount = platforms.filter(
    (p) => loginStatuses.get(p.id) === 'connected'
  ).length;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-gray-700">
          选择平台 ({selected.length}/{platforms.length})
          <span className="ml-2 text-xs text-green-600 font-normal">
            {connectedCount} 个已连接
          </span>
        </span>
        <div className="flex gap-2">
          <button
            onClick={selectConnected}
            className="text-xs text-green-600 hover:text-green-700"
          >
            选已连接
          </button>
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

      <div className="grid grid-cols-5 gap-2">
        {platforms.map((platform) => {
          const isSelected = selected.includes(platform.id);
          const loginStatus = loginStatuses.get(platform.id) ?? 'checking';
          return (
            <button
              key={platform.id}
              onClick={() => toggle(platform.id)}
              className={`relative flex flex-col items-center gap-1 p-2.5 rounded-lg border text-xs
                          transition-colors ${
                            isSelected
                              ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                              : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'
                          }`}
            >
              <StatusDot status={loginStatus} />
              <div className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center text-xs font-bold">
                {platform.name.charAt(0)}
              </div>
              <span className="truncate w-full text-center leading-tight">{platform.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
