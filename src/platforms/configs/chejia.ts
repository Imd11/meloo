import type { PlatformConfig } from '@/shared/types';

export const chejiahaoConfig: PlatformConfig = {
  id: 'chejia',
  name: '车家号',
  icon: 'chejia.png',
  publishUrl: 'https://author.autohome.com.cn/article/create',
  cookieDomain: '.autohome.com.cn',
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
