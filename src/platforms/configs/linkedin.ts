import type { PlatformConfig } from '@/shared/types';

export const linkedinConfig: PlatformConfig = {
  id: 'linkedin',
  name: 'LinkedIn',
  icon: 'linkedin.png',
  publishUrl: 'https://www.linkedin.com/feed/',
  cookieDomain: '.linkedin.com',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div[data-test-id="editor-container"] div[contenteditable="true"]',
    submitButton: 'button[class*="share-actions__primary-action"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="feed-identity-module"]',
  },
  limits: { textLength: 3000, imageCount: 9 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[class*="feed-identity-module"]', timeoutMs: 10000 },
};
