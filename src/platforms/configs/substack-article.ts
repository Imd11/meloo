import type { PlatformConfig } from '@/shared/types';

export const substackArticleConfig: PlatformConfig = {
  id: 'substack-article',
  name: 'Substack Article',
  icon: 'substack.png',
  publishUrl: 'https://substack.com/',
  cookieDomain: '.substack.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'textarea[placeholder="Title"], input[placeholder="Title"], [contenteditable="true"][data-placeholder="Title"], [contenteditable="true"][aria-label="Title"], h1[contenteditable="true"]',
    contentArea: '[contenteditable="true"][data-placeholder*="Start writing"], [contenteditable="true"][aria-label*="Start writing"], div[class*="ProseMirror"][contenteditable="true"], [role="textbox"][contenteditable="true"]',
    submitButton: 'div[role="dialog"] button, button[class*="publish-btn"], button[class*="post"], button',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="user-indicator"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'button, [role="button"], textarea[placeholder="Title"], [contenteditable="true"]', timeoutMs: 15000 },
  tabReuseUrlPatterns: ['*://substack.com/*', '*://*.substack.com/*'],
  execution: {
    mode: 'dom',
    preserveReusableTab: true,
  },
};
