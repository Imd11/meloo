import { initPlatforms } from '@/platforms/init';
initPlatforms();

import type { PopupToBackgroundMessage } from '@/shared/messages';
import { startSync, cancelSync, getTracker } from './syncOrchestrator';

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
