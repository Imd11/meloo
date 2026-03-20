import type { PlatformConfig } from '@/shared/types';

export const wordpressConfig: PlatformConfig = {
  id: 'wordpress',
  name: 'WordPress',
  icon: 'wordpress.png',
  publishUrl: 'https://wordpress.com/post/',
  cookieDomain: '.wordpress.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'h1[class*="editor-post-title"]',
    contentArea: 'div[class*="editor-styles-wrapper"] div[contenteditable="true"]',
    submitButton: 'button[class*="editor-post-publish-button"]',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'div[class*="editor-styles-wrapper"]', timeoutMs: 15000 },
};
