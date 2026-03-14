import type { PlatformConfig } from '@/shared/types';

export const xiaohongshuConfig: PlatformConfig = {
  id: 'xiaohongshu',
  name: '小红书',
  icon: 'xiaohongshu.png',
  publishUrl: 'https://creator.xiaohongshu.com/publish/publish',
  cookieDomain: '.xiaohongshu.com',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div[class*="contentEditor"] div[contenteditable="true"]',
    submitButton: 'button[class*="publishBtn"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="userInfo"]',
  },
  limits: { textLength: 1000, imageCount: 18 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[class*="contentEditor"]', timeoutMs: 10000 },
};
