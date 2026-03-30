import type { PlatformConfig } from '@/shared/types';

export const wordpressConfig: PlatformConfig = {
  id: 'wordpress',
  name: 'WordPress',
  icon: 'wordpress.png',
  publishUrl: 'https://wordpress.com/post/',
  cookieDomain: '.wordpress.com',
  tabReuseUrlPatterns: ['*://wordpress.com/post/*', '*://*/wp-admin/post-new.php*', '*://*/wp-admin/post.php*'],
  contentTypes: ['article'],
  selectors: {
    titleInput: 'h1.editor-post-title__input[contenteditable="true"], h1[aria-label="Add title"][contenteditable="true"], .wp-block-post-title [contenteditable="true"]',
    contentArea: 'p.block-editor-rich-text__editable[contenteditable="true"], p[role="document"][contenteditable="true"], .block-editor-writing-flow .block-editor-rich-text__editable[contenteditable="true"]',
    submitButton: 'button[class*="editor-post-publish-button"]',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'h1.editor-post-title__input[contenteditable="true"], h1[aria-label="Add title"][contenteditable="true"], p.block-editor-rich-text__editable[contenteditable="true"], p[role="document"][contenteditable="true"]', timeoutMs: 15000 },
  execution: {
    mode: 'dom',
    preserveReusableTab: true,
  },
};
