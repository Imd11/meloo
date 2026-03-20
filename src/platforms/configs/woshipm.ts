import type { PlatformConfig } from '@/shared/types';

export const woshipmConfig: PlatformConfig = {
  id: 'woshipm',
  name: '人人都是产品经理',
  icon: 'woshipm.png',
  publishUrl: 'https://www.woshipm.com/submit-article',
  cookieDomain: '.woshipm.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[name="post_title"]',
    contentArea: 'div[class*="ql-editor"][contenteditable="true"]',
    submitButton: 'input[type="submit"]',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'div[class*="ql-editor"]', timeoutMs: 10000 },
};
