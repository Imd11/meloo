import type { PlatformConfig } from '@/shared/types';

export const mediumConfig: PlatformConfig = {
  id: 'medium',
  name: 'Medium',
  icon: 'medium.png',
  publishUrl: 'https://medium.com/new-story',
  cookieDomain: '.medium.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'h1[data-slate-node="element"], h1[contenteditable="true"], h1, textarea[placeholder*="Title"], input[placeholder*="Title"], [contenteditable="true"][data-placeholder*="Title"], [contenteditable="true"][aria-label*="Title"], main h1',
    contentArea: 'div[data-slate-editor="true"], article [contenteditable="true"], article p[data-paragraph-id], main [contenteditable="true"], main p, div[role="textbox"][contenteditable="true"], [aria-label*="Tell your story"], [data-placeholder*="Tell your story"]',
    submitButton: 'button[data-action="publish"]',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'h1, div[data-slate-editor="true"], article [contenteditable="true"], main [contenteditable="true"], [aria-label*="Tell your story"], [data-placeholder*="Tell your story"]', timeoutMs: 10000 },
};
