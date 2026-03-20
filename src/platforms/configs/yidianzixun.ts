import type { PlatformConfig } from '@/shared/types';

export const yidianzixunConfig: PlatformConfig = {
  id: 'yidianzixun',
  name: '一点资讯',
  icon: 'yidianzixun.png',
  publishUrl: 'https://www.yidianzixun.com/channel/creatorCenter/articleWrite',
  cookieDomain: '.yidianzixun.com',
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
