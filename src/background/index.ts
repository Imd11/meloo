import { initPlatforms } from '@/platforms/init';
initPlatforms();

import type { PopupToBackgroundMessage } from '@/shared/messages';
import { startSync, cancelSync, getTracker } from './syncOrchestrator';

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
    }
    return true;
  }
);

console.log('[ContentSync] Background service worker started');
