import type { PlatformConfig } from '@/shared/types';

export const substackNoteConfig: PlatformConfig = {
  id: 'substack-note',
  name: 'Substack Note',
  icon: 'substack.png',
  publishUrl: 'https://substack.com/',
  cookieDomain: '.substack.com',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div[role="dialog"] textarea[placeholder*="What\'s on your mind"], div[role="dialog"] [contenteditable="true"], textarea[placeholder*="What\'s on your mind"], [role="textbox"][contenteditable="true"]',
    submitButton: 'div[role="dialog"] button, button[class*="publish-btn"], button[class*="post"], button',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="user-indicator"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'button, [role="button"], div[role="dialog"], [contenteditable="true"]', timeoutMs: 15000 },
  tabReuseUrlPatterns: ['*://substack.com/*', '*://*.substack.com/*'],
  execution: {
    mode: 'dom',
    preserveReusableTab: true,
  },
};
