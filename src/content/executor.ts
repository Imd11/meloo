import type { PlatformConfig } from '@/shared/types';
import type { BackgroundToContentMessage, ContentToBackgroundMessage } from '@/shared/messages';
import { waitForElement, setInputValue, setContentEditableValue, clickElement } from './domHelpers';
import { injectFiles } from './mediaInjector';
import { DEFAULT_WAIT_TIMEOUT_MS } from '@/shared/constants';

const sendResult = (msg: ContentToBackgroundMessage): void => {
  chrome.runtime.sendMessage(msg);
};

const executePublish = async (
  config: PlatformConfig,
  job: BackgroundToContentMessage['job']
): Promise<void> => {
  // 1. Wait for page to be ready
  const timeout = config.waitCondition?.timeoutMs ?? DEFAULT_WAIT_TIMEOUT_MS;
  const waitSelector = config.waitCondition?.selector ?? config.selectors.contentArea;
  await waitForElement(waitSelector, timeout);

  // 2. Check login status
  if (config.selectors.loginIndicator) {
    const loggedIn = document.querySelector(config.selectors.loginIndicator);
    if (!loggedIn) {
      sendResult({ type: 'execute:login-required' });
      return;
    }
  }

  // 3. Execute steps in order
  for (const step of config.steps) {
    switch (step) {
      case 'fillTitle': {
        if (config.selectors.titleInput && job.title) {
          const titleEl = await waitForElement(config.selectors.titleInput, 5000);
          if (titleEl instanceof HTMLInputElement || titleEl instanceof HTMLTextAreaElement) {
            setInputValue(titleEl, job.title);
          } else if (titleEl instanceof HTMLElement) {
            setContentEditableValue(titleEl, job.title);
          }
        }
        break;
      }
      case 'fillContent': {
        const contentEl = await waitForElement(config.selectors.contentArea, 5000);
        const text = job.content.slice(0, config.limits.textLength);
        if (contentEl instanceof HTMLInputElement || contentEl instanceof HTMLTextAreaElement) {
          setInputValue(contentEl, text);
        } else if (contentEl instanceof HTMLElement) {
          setContentEditableValue(contentEl, text);
        }
        break;
      }
      case 'uploadImages': {
        if (config.selectors.imageUpload && job.imageDataUrls.length > 0) {
          const maxImages = config.limits.imageCount ?? job.imageDataUrls.length;
          const images = job.imageDataUrls.slice(0, maxImages);
          await injectFiles(config.selectors.imageUpload, images, 'image', 'png');
        }
        break;
      }
      case 'uploadAudio': {
        if (config.selectors.audioUpload && job.audioDataUrl) {
          await injectFiles(config.selectors.audioUpload, [job.audioDataUrl], 'audio', 'mp3');
        }
        break;
      }
      case 'submit': {
        if (job.autoPublish) {
          const submitBtn = await waitForElement(config.selectors.submitButton, 5000);
          if (submitBtn instanceof HTMLElement) {
            await clickElement(submitBtn);
          }
        } else {
          // Highlight the submit button for manual confirmation
          const submitBtn = document.querySelector(config.selectors.submitButton);
          if (submitBtn instanceof HTMLElement) {
            submitBtn.style.outline = '3px solid #4f46e5';
            submitBtn.style.outlineOffset = '2px';
            submitBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }
        break;
      }
      case 'setTags': {
        // Platform-specific — handled by adapter overrides
        break;
      }
    }
  }

  sendResult({ type: 'execute:success' });
};

export const handleMessage = (message: BackgroundToContentMessage): void => {
  if (message.type === 'execute') {
    executePublish(message.config, message.job).catch((err) => {
      sendResult({ type: 'execute:failed', error: String(err) });
    });
  }
};
