import type { PlatformConfig } from '@/shared/types';

export const cto51Config: PlatformConfig = {
  id: '51cto',
  name: '51CTO',
  icon: '51cto.png',
  publishUrl: 'https://blog.51cto.com/home/editor',
  cookieDomain: '.51cto.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[class*="title"]',
    contentArea: 'div.CodeMirror-code',
    submitButton: 'button[class*="publish"]',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'div.CodeMirror', timeoutMs: 10000 },
};
