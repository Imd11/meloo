import type { PlatformConfig } from '@/shared/types';

export const mediumConfig: PlatformConfig = {
  id: 'medium',
  name: 'Medium',
  icon: 'medium.png',
  publishUrl: 'https://medium.com/new-story',
  cookieDomain: '.medium.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'h1[data-slate-node="element"]',
    contentArea: 'div[data-slate-editor="true"]',
    submitButton: 'button[data-action="publish"]',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'div[data-slate-editor="true"]', timeoutMs: 10000 },
};
