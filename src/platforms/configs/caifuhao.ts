import type { PlatformConfig } from '@/shared/types';

export const caifuhaoConfig: PlatformConfig = {
  id: 'caifuhao',
  name: '财富号',
  icon: 'caifuhao.png',
  publishUrl: 'https://guba.eastmoney.com/fortunes/article/post',
  cookieDomain: '.eastmoney.com',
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
