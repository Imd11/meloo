import type { PlatformConfig } from '@/shared/types';

export const lineConfig: PlatformConfig = {
  id: 'line',
  name: 'LINE',
  icon: 'channels.png',
  publishUrl: 'https://manager.line.biz/',
  cookieDomain: '.line.biz',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div[contenteditable="true"], textarea',
    submitButton: 'button, [role="button"]',
    imageUpload: 'input[type="file"][accept*="image"], input[type="file"]',
    loginIndicator: 'img, [class*="avatar"], [class*="profile"]',
  },
  limits: { textLength: 10000, imageCount: 10 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[contenteditable="true"], textarea', timeoutMs: 10000 },
};
