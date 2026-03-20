import type { PlatformConfig } from '@/shared/types';

export const xueqiuConfig: PlatformConfig = {
  id: 'xueqiu',
  name: '雪球',
  icon: 'xueqiu.png',
  publishUrl: 'https://xueqiu.com/',
  cookieDomain: '.xueqiu.com',
  contentTypes: ['post', 'article'],
  selectors: {
    titleInput: 'div[class*="editor__title"] input',
    contentArea: 'div[class*="editor__content"] div[contenteditable="true"]',
    submitButton: 'button[class*="editor__submit"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'a[class*="user-name"]',
  },
  limits: { textLength: 10000, imageCount: 9 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[class*="editor__content"]', timeoutMs: 10000 },
};
