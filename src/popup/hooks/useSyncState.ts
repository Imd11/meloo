import { useState, useEffect, useCallback } from 'react';
import type { SyncJob, PlatformSyncStatus } from '@/shared/types';
import type { BackgroundToPopupMessage } from '@/shared/messages';

interface SyncState {
  syncing: boolean;
  statuses: Map<string, PlatformSyncStatus>;
  startSync: (jobs: SyncJob | SyncJob[]) => Promise<void>;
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
      }
    };

    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  const waitForSyncComplete = useCallback(
    () =>
      new Promise<void>((resolve) => {
        const listener = (message: BackgroundToPopupMessage) => {
          if (message.type !== 'sync:complete') return;
          chrome.runtime.onMessage.removeListener(listener);
          resolve();
        };
        chrome.runtime.onMessage.addListener(listener);
      }),
    [],
  );

  const startSync = useCallback(async (jobs: SyncJob | SyncJob[]) => {
    const queue = Array.isArray(jobs) ? jobs : [jobs];
    setSyncing(true);

    const initial = new Map<string, PlatformSyncStatus>();
    for (const job of queue) {
      for (const id of job.platformIds) {
        initial.set(id, { state: 'pending' });
      }
    }
    setStatuses(initial);

    try {
      for (const job of queue) {
        chrome.runtime.sendMessage({ type: 'sync:start', job });
        await waitForSyncComplete();
      }
    } finally {
      setSyncing(false);
    }
  }, [waitForSyncComplete]);

  return { syncing, statuses, startSync };
};
