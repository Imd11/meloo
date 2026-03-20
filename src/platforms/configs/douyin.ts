import type { PlatformConfig } from '@/shared/types';

export const douyinConfig: PlatformConfig = {
  id: 'douyin',
  name: '抖音(图文)',
  icon: 'douyin.png',
  publishUrl: 'https://creator.douyin.com/creator-micro/content/upload',
  cookieDomain: '.douyin.com',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div[class*="editor"] div[contenteditable="true"], div[placeholder*="描述"], textarea[placeholder*="描述"], textarea',
    submitButton: 'button[class*="publish"], div[class*="publish-btn"], button[type="button"]',
    imageUpload: 'input[type="file"][accept*="image"], input[type="file"]',
    loginIndicator: 'div[class*="user-info"], a[class*="avatar"]',
  },
  limits: { textLength: 2000, imageCount: 35 },
  steps: ['uploadImages', 'fillContent', 'submit'],
  waitCondition: { selector: 'input[type="file"], textarea, div[contenteditable="true"]', timeoutMs: 10000 },
};
