import type { PlatformConfig } from '@/shared/types';

export const segmentfaultConfig: PlatformConfig = {
  id: 'segmentfault',
  name: '思否',
  icon: 'segmentfault.png',
  publishUrl: 'https://segmentfault.com/write',
  cookieDomain: '.segmentfault.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[placeholder*="标题"]',
    contentArea: 'div.CodeMirror-code',
    submitButton: 'button[class*="publish"]',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'div.CodeMirror', timeoutMs: 10000 },
};
