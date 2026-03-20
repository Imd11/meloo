import type { PlatformConfig } from '@/shared/types';

export const sspaiConfig: PlatformConfig = {
  id: 'sspai',
  name: '少数派',
  icon: 'sspai.png',
  publishUrl: 'https://sspai.com/post/new',
  cookieDomain: '.sspai.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[placeholder*="标题"]',
    contentArea: 'div[class*="ProseMirror"]',
    submitButton: 'button[class*="publish"]',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'div[class*="ProseMirror"]', timeoutMs: 10000 },
};
