import type { PlatformConfig } from '@/shared/types';

export const meipianConfig: PlatformConfig = {
  id: 'meipian',
  name: '美篇',
  icon: 'meipian.png',
  publishUrl: 'https://www.meipian.cn/write',
  cookieDomain: '.meipian.cn',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[placeholder*="标题"]',
    contentArea: 'div[class*="editor"][contenteditable="true"]',
    submitButton: 'button[class*="publish"]',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'div[class*="editor"][contenteditable="true"]', timeoutMs: 10000 },
};
