import type { PlatformConfig } from '@/shared/types';

export const penguinConfig: PlatformConfig = {
  id: 'penguin',
  name: '企鹅号',
  icon: 'penguin.png',
  publishUrl: 'https://om.qq.com/article/preview/0',
  cookieDomain: '.qq.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[class*="title"], textarea[class*="title"], input[placeholder*="标题"], textarea[placeholder*="标题"], div[contenteditable="true"][data-placeholder*="标题"], div[contenteditable="true"][aria-label*="标题"]',
    contentArea: 'div[class*="ql-editor"][contenteditable="true"], div[class*="ProseMirror"][contenteditable="true"], div[class*="editor"] [contenteditable="true"], div[role="textbox"][contenteditable="true"], body[contenteditable="true"]',
    submitButton: 'button[class*="submit"]',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'div[class*="ql-editor"], div[class*="ProseMirror"], div[class*="editor"], iframe', timeoutMs: 10000 },
};
