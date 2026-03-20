import type { PlatformConfig } from '@/shared/types';

export const smzdmConfig: PlatformConfig = {
  id: 'smzdm',
  name: '什么值得买',
  icon: 'smzdm.png',
  publishUrl: 'https://post.smzdm.com/article/submit',
  cookieDomain: '.smzdm.com',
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
