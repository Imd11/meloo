import type { PlatformConfig } from '@/shared/types';

export const linkedinConfig: PlatformConfig = {
  id: 'linkedin',
  name: 'LinkedIn',
  icon: 'linkedin.png',
  publishUrl: 'https://www.linkedin.com/feed/',
  cookieDomain: '.linkedin.com',
  contentTypes: ['post'],
  selectors: {
    preClickTrigger: '[class*="share-box-feed-entry__trigger"], [class*="share-box-feed-entry__top-bar"]',
    contentArea: 'div[role="dialog"] div[data-test-id="editor-container"] div[contenteditable="true"], div[role="dialog"] div[role="textbox"][contenteditable="true"], div[role="dialog"] div[contenteditable="true"][aria-label*="text editor" i], div[role="dialog"] div.ql-editor[contenteditable="true"], div[role="dialog"] div.editor-content[contenteditable="true"]',
    submitButton: 'button[class*="share-actions__primary-action"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="feed-identity-module"]',
  },
  limits: { textLength: 3000, imageCount: 9 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  execution: {
    mode: 'dom',
    preserveReusableTab: true,
  },
  waitCondition: { selector: 'div[class*="share-box-feed-entry"]', timeoutMs: 10000 },
};
