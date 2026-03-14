import type { PlatformConfig } from '@/shared/types';

export const okjikeConfig: PlatformConfig = {
  id: 'okjike',
  name: '即刻',
  icon: 'okjike.png',
  publishUrl: 'https://web.okjike.com/',
  cookieDomain: '.okjike.com',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div[class*="editor"] textarea',
    submitButton: 'button[class*="submit"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="user-avatar"]',
  },
  limits: { textLength: 3000, imageCount: 9 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[class*="editor"]', timeoutMs: 10000 },
};
