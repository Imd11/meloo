import React from 'react';
import type { PlatformSyncStatus } from '@/shared/types';
import { allPlatformConfigs } from '@/platforms/configs';

interface SyncStatusProps {
  statuses: Map<string, PlatformSyncStatus>;
}

const STATE_LABELS: Record<PlatformSyncStatus['state'], string> = {
  pending: '等待中',
  checking: '检查中...',
  publishing: '发布中...',
  success: '成功',
  failed: '失败',
  skipped: '跳过',
};

const STATE_COLORS: Record<PlatformSyncStatus['state'], string> = {
  pending: 'text-gray-400',
  checking: 'text-blue-500',
  publishing: 'text-blue-500',
  success: 'text-green-600',
  failed: 'text-red-600',
  skipped: 'text-yellow-600',
};

export const SyncStatus: React.FC<SyncStatusProps> = ({ statuses }) => {
  const entries = Array.from(statuses.entries());
  const total = entries.length;
  const done = entries.filter(
    ([, s]) => s.state === 'success' || s.state === 'failed' || s.state === 'skipped'
  ).length;

  return (
    <div className="border border-gray-200 rounded-lg p-3 space-y-2">
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium text-gray-700">同步进度</span>
        <span className="text-gray-500">{done}/{total}</span>
      </div>

      <div className="w-full bg-gray-200 rounded-full h-1.5">
        <div
          className="bg-indigo-600 h-1.5 rounded-full transition-all"
          style={{ width: `${total > 0 ? (done / total) * 100 : 0}%` }}
        />
      </div>

      <div className="max-h-40 overflow-y-auto space-y-1">
        {entries.map(([platformId, status]) => {
          const config = allPlatformConfigs.find((c) => c.id === platformId);
          const name = config?.name ?? platformId;
          return (
            <div key={platformId} className="flex items-center justify-between text-xs">
              <span className="text-gray-700">{name}</span>
              <span className={STATE_COLORS[status.state]}>
                {STATE_LABELS[status.state]}
                {status.state === 'failed' && 'error' in status && (
                  <span className="ml-1 text-gray-400">({status.error})</span>
                )}
                {status.state === 'skipped' && 'reason' in status && (
                  <span className="ml-1 text-gray-400">
                    ({status.reason === 'not_logged_in' ? '未登录' : '不支持'})
                  </span>
                )}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
