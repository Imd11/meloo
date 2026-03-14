import type { PlatformConfig } from '@/shared/types';

export const weiboConfig: PlatformConfig = {
  id: 'weibo',
  name: '微博',
  icon: 'weibo.png',
  publishUrl: 'https://weibo.com/',
  cookieDomain: '.weibo.com',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'textarea[class*="Form_input"]',
    submitButton: 'button[class*="Form_btn"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'a[href*="/profile"]',
  },
  limits: { textLength: 2000, imageCount: 9 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'textarea[class*="Form_input"]', timeoutMs: 10000 },
};
