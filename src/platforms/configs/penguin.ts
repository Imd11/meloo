import type { PlatformConfig } from '@/shared/types';

export const penguinConfig: PlatformConfig = {
  id: 'penguin',
  name: '企鹅号',
  icon: 'penguin.png',
  publishUrl: 'https://om.qq.com/article/preview/0',
  cookieDomain: '.qq.com',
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
