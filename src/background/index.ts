import { initPlatforms } from '@/platforms/init';
initPlatforms();

import type { PopupToBackgroundMessage } from '@/shared/messages';
import { startSync, cancelSync, getTracker } from './syncOrchestrator';

/**
 * Fetch an image URL and return as a base64 data URL.
 * Running in background context allows setting custom Referer headers,
 * bypassing CDN hotlink protection that blocks chrome-extension:// origin.
 */
async function fetchImageAsDataUrl(url: string, referer?: string): Promise<string | null> {
  try {
    const headers: Record<string, string> = {};
    if (referer) headers['Referer'] = referer;
    const res = await fetch(url, { headers, credentials: 'omit' });
    if (!res.ok) return null;
    const buffer = await res.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    // Convert to base64 in chunks to avoid call stack overflow for large images
    const chunkSize = 8192;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...Array.from(bytes.subarray(i, Math.min(i + chunkSize, bytes.length))));
    }
    const contentType = res.headers.get('content-type') || 'image/jpeg';
    return `data:${contentType};base64,${btoa(binary)}`;
  } catch {
    return null;
  }
}

async function fetchExternalResource(
  url: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
  }
) {
  try {
    const response = await fetch(url, {
      method: init?.method ?? 'GET',
      headers: init?.headers,
      body: init?.body,
      signal: init?.timeoutMs ? AbortSignal.timeout(init.timeoutMs) : undefined,
      credentials: 'omit',
    });

    const body = await response.text();
    return {
      ok: response.ok,
      status: response.status,
      statusText: response.statusText,
      headers: Array.from(response.headers.entries()),
      body,
    };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      statusText: 'NETWORK_ERROR',
      headers: [] as Array<[string, string]>,
      body: '',
      error: error instanceof Error ? error.message : 'Failed to fetch',
    };
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'external-stream') return;

  const activeRequests = new Map<string, AbortController>();

  port.onMessage.addListener((message) => {
    if (!message || typeof message !== 'object') return;

    if (message.type === 'abort' && typeof message.requestId === 'string') {
      activeRequests.get(message.requestId)?.abort();
      activeRequests.delete(message.requestId);
      return;
    }

    if (message.type !== 'start' || typeof message.requestId !== 'string' || typeof message.url !== 'string') {
      return;
    }

    const controller = new AbortController();
    activeRequests.set(message.requestId, controller);

    void (async () => {
      try {
        const response = await fetch(message.url, {
          method: message.init?.method ?? 'GET',
          headers: message.init?.headers,
          body: message.init?.body,
          credentials: 'omit',
          signal: controller.signal,
        });

        port.postMessage({
          type: 'response',
          requestId: message.requestId,
          status: response.status,
          statusText: response.statusText,
          headers: Array.from(response.headers.entries()),
        });

        const reader = response.body?.getReader();
        if (!reader) {
          const body = await response.text();
          if (body) {
            port.postMessage({
              type: 'chunk',
              requestId: message.requestId,
              chunk: body,
            });
          }
          port.postMessage({ type: 'end', requestId: message.requestId });
          return;
        }

        const decoder = new TextDecoder('utf-8');
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = decoder.decode(value, { stream: true });
          if (chunk) {
            port.postMessage({
              type: 'chunk',
              requestId: message.requestId,
              chunk,
            });
          }
        }

        const trailing = decoder.decode();
        if (trailing) {
          port.postMessage({
            type: 'chunk',
            requestId: message.requestId,
            chunk: trailing,
          });
        }

        port.postMessage({ type: 'end', requestId: message.requestId });
      } catch (error) {
        port.postMessage({
          type: 'error',
          requestId: message.requestId,
          error: error instanceof Error ? error.message : 'Failed to fetch',
        });
      } finally {
        activeRequests.delete(message.requestId);
      }
    })();
  });

  port.onDisconnect.addListener(() => {
    activeRequests.forEach((controller) => controller.abort());
    activeRequests.clear();
  });
});

// Open app page in new tab when extension icon is clicked
chrome.action.onClicked.addListener(async () => {
  const appUrl = chrome.runtime.getURL('src/popup/index.html');

  // Reuse existing tab if already open
  const tabs = await chrome.tabs.query({ url: appUrl });
  if (tabs.length > 0 && tabs[0].id) {
    await chrome.tabs.update(tabs[0].id, { active: true });
    await chrome.windows.update(tabs[0].windowId!, { focused: true });
  } else {
    await chrome.tabs.create({ url: appUrl });
  }
});

chrome.runtime.onMessage.addListener(
  (message: PopupToBackgroundMessage, _sender, sendResponse) => {
    switch (message.type) {
      case 'sync:start':
        void startSync(message.job);
        sendResponse({ ok: true });
        break;
      case 'sync:start-adapted': {
        // 将 AdaptedSyncJob 拆分为多个 SyncJob（每个平台一个）
        const { adaptedJob } = message;
        const jobs = adaptedJob.platformPayloads.map((payload) => ({
          id: `${adaptedJob.id}-${payload.platformId}`,
          contentType: payload.contentType,
          title: payload.title,
          content: payload.body,
          coverImageDataUrl: payload.coverImageDataUrl,
          imageDataUrls: payload.imageDataUrls,
          audioDataUrl: payload.audioDataUrl,
          platformIds: [payload.platformId],
          targets: payload.target ? { [payload.platformId]: payload.target } : undefined,
          autoPublish: payload.autoPublish,
        }));
        // 依次执行每个平台的 SyncJob（异步，不阻塞）
        void (async () => {
          for (const job of jobs) {
            await startSync(job);
          }
        })();
        sendResponse({ ok: true });
        break;
      }
      case 'sync:cancel':
        cancelSync();
        sendResponse({ ok: true });
        break;
      case 'sync:status-request': {
        const statuses = Object.fromEntries(getTracker().getAll());
        sendResponse({ statuses });
        break;
      }
      case 'external:fetch': {
        void fetchExternalResource(message.url, message.init).then(sendResponse);
        break;
      }
      case 'profile:fetch-image': {
        void fetchImageAsDataUrl(message.url, message.referer).then(sendResponse);
        break;
      }
    }
    return true;
  }
);

console.log('[Meloo] Background service worker started');
