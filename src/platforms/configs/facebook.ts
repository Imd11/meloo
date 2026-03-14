import type { PlatformConfig } from '@/shared/types';

export const facebookConfig: PlatformConfig = {
  id: 'facebook',
  name: 'Facebook',
  icon: 'facebook.png',
  publishUrl: 'https://www.facebook.com/',
  cookieDomain: '.facebook.com',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div[role="textbox"][contenteditable="true"]',
    submitButton: 'div[aria-label="Post"][role="button"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[aria-label="Account"]',
  },
  limits: { textLength: 63206, imageCount: 10 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[role="textbox"]', timeoutMs: 10000 },
};
