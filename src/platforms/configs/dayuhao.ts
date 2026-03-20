import type { PlatformConfig } from '@/shared/types';

export const dayuhaoConfig: PlatformConfig = {
  id: 'dayuhao',
  name: '大鱼号',
  icon: 'dayuhao.png',
  publishUrl: 'https://mp.uc.cn/article/post',
  cookieDomain: '.uc.cn',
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
