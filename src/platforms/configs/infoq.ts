import type { PlatformConfig } from '@/shared/types';

export const infoqConfig: PlatformConfig = {
  id: 'infoq',
  name: 'InfoQ',
  icon: 'infoq.png',
  publishUrl: 'https://www.infoq.cn/pub/editor',
  cookieDomain: '.infoq.cn',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[placeholder*="标题"]',
    contentArea: 'div[class*="ql-editor"][contenteditable="true"]',
    submitButton: 'button[class*="submit"]',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'div[class*="ql-editor"]', timeoutMs: 10000 },
};
