import type { PlatformConfig } from '@/shared/types';

export const jianshuConfig: PlatformConfig = {
  id: 'jianshu',
  name: '简书',
  icon: 'jianshu.png',
  publishUrl: 'https://www.jianshu.com/writer',
  cookieDomain: '.jianshu.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'textarea.title, input.title, input[placeholder*="标题"], textarea[placeholder*="标题"], div[contenteditable="true"][data-placeholder*="标题"], div[contenteditable="true"][aria-label*="标题"]',
    contentArea: 'div.ProseMirror[contenteditable="true"], div.ProseMirror, div[class*="ql-editor"][contenteditable="true"], article [contenteditable="true"], div[role="textbox"][contenteditable="true"]',
    submitButton: 'div.btn.btn-success.publish-btn',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'div.ProseMirror, div[class*="ql-editor"], article [contenteditable="true"]', timeoutMs: 10000 },
};
