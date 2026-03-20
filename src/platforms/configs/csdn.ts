import type { PlatformConfig } from '@/shared/types';

export const csdnConfig: PlatformConfig = {
  id: 'csdn',
  name: 'CSDN',
  icon: 'csdn.png',
  publishUrl: 'https://mp.csdn.net/mp_blog/creation/editor',
  cookieDomain: '.csdn.net',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[placeholder*="输入文章标题"], textarea[placeholder*="输入文章标题"], [contenteditable="true"][data-placeholder*="输入文章标题"]',
    contentArea: 'body.htmledit_views[contenteditable="true"], body.cke_editable[contenteditable="true"], div[class*="editor"] [contenteditable="true"], div[class*="ProseMirror"][contenteditable="true"], div[class*="bytemd"] [contenteditable="true"], div[contenteditable="true"][data-placeholder*="请输入正文"], div[contenteditable="true"][aria-label*="正文"]',
    submitButton: 'button.btn-publish-do',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'div[class*="editor"], div[class*="ProseMirror"], div[class*="bytemd"], iframe', timeoutMs: 15000 },
};
