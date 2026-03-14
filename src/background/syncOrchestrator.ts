import type { SyncJob, SyncRecord } from '@/shared/types';
import type { ContentToBackgroundMessage, BackgroundToContentMessage } from '@/shared/messages';
import { allPlatformConfigs } from '@/platforms/configs';
import { openTabAndWait, closeTab } from './tabManager';
import { StatusTracker } from './statusTracker';
import { appendSyncRecord } from '@/shared/storage';

const tracker = new StatusTracker();
let cancelled = false;

export const getTracker = (): StatusTracker => tracker;

export const startSync = async (job: SyncJob): Promise<void> => {
  cancelled = false;
  tracker.init(job.platformIds);
  broadcastAllStatuses();

  for (const platformId of job.platformIds) {
    if (cancelled) break;

    const config = allPlatformConfigs.find((c) => c.id === platformId);
    if (!config) {
      tracker.update(platformId, { state: 'failed', error: 'Unknown platform' });
      broadcastStatus(platformId);
      continue;
    }

    if (!config.contentTypes.includes(job.contentType)) {
      tracker.update(platformId, { state: 'skipped', reason: 'unsupported_content_type' });
      broadcastStatus(platformId);
      continue;
    }

    tracker.update(platformId, { state: 'checking' });
    broadcastStatus(platformId);

    let tabId: number | undefined;
    try {
      tabId = await openTabAndWait(config.publishUrl);
      tracker.update(platformId, { state: 'publishing' });
      broadcastStatus(platformId);

      const executeMsg: BackgroundToContentMessage = {
        type: 'execute',
        config,
        job: {
          contentType: job.contentType,
          title: job.title,
          content: job.content,
          imageDataUrls: job.imageDataUrls,
          audioDataUrl: job.audioDataUrl,
          autoPublish: job.autoPublish,
        },
      };

      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['scripts/content.js'],
      });

      const result = await sendMessageToTab<ContentToBackgroundMessage>(tabId, executeMsg);

      if (result.type === 'execute:success') {
        tracker.update(platformId, { state: 'success', url: result.url });
      } else if (result.type === 'execute:login-required') {
        tracker.update(platformId, { state: 'skipped', reason: 'not_logged_in' });
      } else {
        tracker.update(platformId, { state: 'failed', error: result.error });
      }

      if (job.autoPublish || result.type !== 'execute:success') {
        await closeTab(tabId);
      }
    } catch (err) {
      tracker.update(platformId, { state: 'failed', error: String(err) });
      if (tabId) await closeTab(tabId);
    }

    broadcastStatus(platformId);
  }

  await saveSyncRecord(job);
  chrome.runtime.sendMessage({ type: 'sync:complete' }).catch(() => {});
};

export const cancelSync = (): void => {
  cancelled = true;
};

const sendMessageToTab = <T>(tabId: number, message: BackgroundToContentMessage): Promise<T> =>
  new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Content script response timeout')), 30_000);
    chrome.tabs.sendMessage(tabId, message, (response: T) => {
      clearTimeout(timeout);
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });

const broadcastStatus = (platformId: string): void => {
  const status = tracker.get(platformId);
  if (status) {
    chrome.runtime.sendMessage({ type: 'sync:status-update', platformId, status }).catch(() => {});
  }
};

const broadcastAllStatuses = (): void => {
  for (const [platformId] of tracker.getAll()) {
    broadcastStatus(platformId);
  }
};

const saveSyncRecord = async (job: SyncJob): Promise<void> => {
  const record: SyncRecord = {
    id: job.id,
    timestamp: Date.now(),
    contentType: job.contentType,
    title: job.title,
    contentPreview: job.content.slice(0, 100),
    results: job.platformIds.map((platformId) => {
      const status = tracker.get(platformId);
      if (!status) return { platformId, status: 'failed' as const, error: 'Unknown' };
      if (status.state === 'success') return { platformId, status: 'success' as const, url: status.url };
      if (status.state === 'skipped') return { platformId, status: 'skipped' as const };
      return { platformId, status: 'failed' as const, error: status.state === 'failed' ? status.error : 'Incomplete' };
    }),
  };
  await appendSyncRecord(record);
};
