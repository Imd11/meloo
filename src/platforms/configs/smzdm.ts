import type { PlatformConfig } from '@/shared/types';

export const smzdmConfig: PlatformConfig = {
  id: 'smzdm',
  name: '什么值得买',
  icon: 'smzdm.png',
  publishUrl: 'https://post.smzdm.com/article/submit',
  cookieDomain: '.smzdm.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[placeholder*="标题"], textarea[placeholder*="标题"], input[class*="title"], textarea[class*="title"], div[contenteditable="true"][data-placeholder*="标题"], div[contenteditable="true"][aria-label*="标题"]',
    contentArea: 'div[class*="ql-editor"][contenteditable="true"], div[class*="ProseMirror"][contenteditable="true"], div[class*="editor"] [contenteditable="true"], div[role="textbox"][contenteditable="true"], body[contenteditable="true"]',
    submitButton: 'button[class*="submit"]',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'div[class*="ql-editor"], div[class*="ProseMirror"], div[class*="editor"], iframe', timeoutMs: 10000 },
};
