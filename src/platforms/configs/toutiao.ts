import type { PlatformConfig } from '@/shared/types';

export const toutiaoConfig: PlatformConfig = {
  id: 'toutiao',
  name: '微头条',
  icon: 'toutiao.png',
  publishUrl: 'https://mp.toutiao.com/profile_v4/weitoutiao/publish',
  cookieDomain: '.toutiao.com',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div[class*="editor"] div[contenteditable="true"]',
    submitButton: 'button[class*="publish-btn"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="avatar"]',
  },
  limits: { textLength: 2000, imageCount: 9 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[class*="editor"]', timeoutMs: 10000 },
};
