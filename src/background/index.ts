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
      case 'sync:cancel':
        cancelSync();
        sendResponse({ ok: true });
        break;
      case 'sync:status-request': {
        const statuses = Object.fromEntries(getTracker().getAll());
        sendResponse({ statuses });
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
