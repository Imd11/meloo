import type { PlatformConfig } from '@/shared/types';

export const bilibiliConfig: PlatformConfig = {
  id: 'bilibili',
  name: 'B站专栏',
  icon: 'bilibili.png',
  publishUrl: 'https://member.bilibili.com/platform/upload/text/edit',
  cookieDomain: '.bilibili.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[class*="article-title"][placeholder*="标题"]',
    contentArea: 'div[class*="ql-editor"][contenteditable="true"]',
    submitButton: 'button[class*="submit-btn"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'a[class*="header-entry-avatar"]',
  },
  limits: { textLength: 50000 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[class*="ql-editor"]', timeoutMs: 10000 },
};
