import type { PlatformConfig } from '@/shared/types';

export const tonghuashunConfig: PlatformConfig = {
  id: 'tonghuashun',
  name: '同花顺',
  icon: 'tonghuashun.png',
  publishUrl: 'https://isc.10jqka.com.cn/#/article/create',
  cookieDomain: '.10jqka.com.cn',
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
