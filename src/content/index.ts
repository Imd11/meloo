import type { BackgroundToContentMessage, ContentToBackgroundMessage } from '@/shared/messages';
import { executePublish } from './executor';

chrome.runtime.onMessage.addListener(
  (
    message: BackgroundToContentMessage,
    _sender,
    sendResponse: (response: ContentToBackgroundMessage) => void
  ) => {
    if (message.type === 'execute') {
      executePublish(message.config, message.job)
        .then(sendResponse)
        .catch((err) =>
          sendResponse({ type: 'execute:failed', error: String(err) })
        );
      return true; // Keep message channel open for async response
    }
  }
);

// Signal that the content script is ready to receive messages.
// The background waits for this before sending the execute command.
chrome.runtime.sendMessage({ type: 'content:ready' }).catch(() => {});
