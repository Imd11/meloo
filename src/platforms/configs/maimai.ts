import type { PlatformConfig } from '@/shared/types';

export const maimaiConfig: PlatformConfig = {
  id: 'maimai',
  name: '脉脉',
  icon: 'maimai.png',
  publishUrl: 'https://maimai.cn/',
  cookieDomain: '.maimai.cn',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'textarea[class*="post-editor"]',
    submitButton: 'button[class*="post-submit"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="user-avatar"]',
  },
  limits: { textLength: 3000, imageCount: 9 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'textarea[class*="post-editor"]', timeoutMs: 10000 },
};
