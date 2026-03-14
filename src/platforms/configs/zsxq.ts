import type { PlatformConfig } from '@/shared/types';

export const zsxqConfig: PlatformConfig = {
  id: 'zsxq',
  name: '知识星球',
  icon: 'zsxq.png',
  publishUrl: 'https://wx.zsxq.com/',
  cookieDomain: '.zsxq.com',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div[class*="ql-editor"][contenteditable="true"]',
    submitButton: 'button[class*="submit-btn"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="user-info"]',
  },
  limits: { textLength: 10000, imageCount: 9 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[class*="ql-editor"]', timeoutMs: 10000 },
};
