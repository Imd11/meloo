import type { PlatformConfig } from '@/shared/types';

export const neteaseConfig: PlatformConfig = {
  id: 'netease',
  name: '网易号',
  icon: 'netease.png',
  publishUrl: 'https://mp.163.com/admin/article/create.html',
  cookieDomain: '.163.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[class*="title"]',
    contentArea: 'div[class*="ql-editor"][contenteditable="true"]',
    submitButton: 'button[class*="submit"]',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'div[class*="ql-editor"]', timeoutMs: 10000 },
};
