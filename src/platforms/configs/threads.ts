import type { PlatformConfig } from '@/shared/types';

export const threadsConfig: PlatformConfig = {
  id: 'threads',
  name: 'Threads',
  icon: 'threads.png',
  publishUrl: 'https://www.threads.net/',
  cookieDomain: '.threads.net',
  contentTypes: ['post'],
  selectors: {
    preClickTrigger: '[aria-label="Create"], [aria-label="创建"], [data-testid="new-post-button"]',
    contentArea: 'div[contenteditable="true"][role="textbox"]',
    submitButton: 'div[role="button"][class*="post"], button[class*="post"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'a[href*="/profile"]',
  },
  limits: { textLength: 500, imageCount: 10 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  execution: {
    mode: 'dom',
    preserveReusableTab: true,
  },
  waitCondition: { selector: 'div[contenteditable="true"]', timeoutMs: 10000 },
};
