import type { PlatformConfig } from '@/shared/types';

export const xiaohongshuConfig: PlatformConfig = {
  id: 'xiaohongshu',
  name: '小红书',
  icon: 'xiaohongshu.png',
  publishUrl: 'https://creator.xiaohongshu.com/publish/publish',
  cookieDomain: '.xiaohongshu.com',
  contentTypes: ['post'],
  selectors: {
    contentArea:
      'div[class*="contentEditor"] div[contenteditable="true"], textarea[placeholder*="正文"], textarea[placeholder*="内容"], textarea[placeholder*="描述"], div[contenteditable="true"][data-placeholder*="正文"], div[contenteditable="true"][placeholder*="正文"], div[contenteditable="true"][aria-label*="正文"], div[contenteditable="true"][data-placeholder*="描述"], div[role="textbox"][contenteditable="true"]',
    submitButton: 'button[class*="publishBtn"], button[class*="submit"], button[class*="publish"], button[type="button"]',
    imageUpload: 'input[type="file"][accept*="image"], input[type="file"]',
    loginIndicator: 'div[class*="userInfo"]',
  },
  limits: { textLength: 1000, imageCount: 18 },
  steps: ['uploadImages', 'fillContent', 'submit'],
  waitCondition: {
    selector:
      'div[class*="contentEditor"], textarea[placeholder*="正文"], textarea[placeholder*="描述"], div[contenteditable="true"][data-placeholder*="正文"], input[type="file"]',
    timeoutMs: 10000,
  },
};
