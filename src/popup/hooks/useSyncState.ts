import { useState, useEffect, useCallback } from 'react';
import type { SyncJob, PlatformSyncStatus } from '@/shared/types';
import type { BackgroundToPopupMessage } from '@/shared/messages';

interface SyncState {
  syncing: boolean;
  statuses: Map<string, PlatformSyncStatus>;
  startSync: (job: SyncJob) => void;
}

export const useSyncState = (): SyncState => {
  const [syncing, setSyncing] = useState(false);
  const [statuses, setStatuses] = useState<Map<string, PlatformSyncStatus>>(new Map());

  useEffect(() => {
    const listener = (message: BackgroundToPopupMessage) => {
      if (message.type === 'sync:status-update') {
        setStatuses((prev) => {
          const next = new Map(prev);
          next.set(message.platformId, message.status);
          return next;
        });
      } else if (message.type === 'sync:complete') {
        setSyncing(false);
      }
    };

    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  const startSync = useCallback((job: SyncJob) => {
    setSyncing(true);
    const initial = new Map<string, PlatformSyncStatus>();
    for (const id of job.platformIds) {
      initial.set(id, { state: 'pending' });
    }
    setStatuses(initial);
    chrome.runtime.sendMessage({ type: 'sync:start', job });
  }, []);

  return { syncing, statuses, startSync };
};
