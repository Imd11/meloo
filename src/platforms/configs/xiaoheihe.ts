import type { PlatformConfig } from '@/shared/types';

export const xiaoheiheConfig: PlatformConfig = {
  id: 'xiaoheihe',
  name: '小黑盒',
  icon: 'xiaoheihe.png',
  publishUrl: 'https://www.xiaoheihe.cn/',
  cookieDomain: '.xiaoheihe.cn',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div[class*="post-editor"] textarea',
    submitButton: 'button[class*="post-submit"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="user-avatar"]',
  },
  limits: { textLength: 5000, imageCount: 9 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[class*="post-editor"]', timeoutMs: 10000 },
};
