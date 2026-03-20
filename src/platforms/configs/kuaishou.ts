import type { PlatformConfig } from '@/shared/types';

export const kuaishouConfig: PlatformConfig = {
  id: 'kuaishou',
  name: '快手(图文)',
  icon: 'kuaishou.png',
  publishUrl: 'https://cp.kuaishou.com/article/publish/video',
  cookieDomain: '.kuaishou.com',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'textarea[class*="description"], div[class*="editor"] textarea, textarea, [placeholder*="作品描述"]',
    submitButton: 'button[class*="submit"], button[class*="publish"], button',
    imageUpload: 'input[type="file"][accept*="image"], input[type="file"]',
    loginIndicator: 'div[class*="user-info"]',
  },
  limits: { textLength: 1000, imageCount: 9 },
  steps: ['uploadImages', 'fillContent', 'submit'],
  waitCondition: { selector: 'input[type="file"], textarea[class*="description"], [placeholder*="作品描述"]', timeoutMs: 10000 },
};
