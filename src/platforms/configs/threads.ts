import type { PlatformConfig } from '@/shared/types';

export const threadsConfig: PlatformConfig = {
  id: 'threads',
  name: 'Threads',
  icon: 'threads.png',
  publishUrl: 'https://www.threads.net/',
  cookieDomain: '.threads.net',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div[contenteditable="true"][role="textbox"]',
    submitButton: 'div[role="button"][class*="post"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'a[href*="/profile"]',
  },
  limits: { textLength: 500, imageCount: 10 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[contenteditable="true"]', timeoutMs: 10000 },
};
