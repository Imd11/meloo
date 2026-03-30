import type { PlatformConfig } from '@/shared/types';

export const csdnConfig: PlatformConfig = {
  id: 'csdn',
  name: 'CSDN',
  icon: 'csdn.png',
  publishUrl: 'https://editor.csdn.net/md/?not_checkout=1&spm=1015.2103.3001.8066',
  cookieDomain: '.csdn.net',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input.article-bar__title, input[placeholder*="请输入文章标题"], textarea#txtTitle, textarea.el_mcm-textarea__inner, input[placeholder*="输入文章标题"], textarea[placeholder*="输入文章标题"], [contenteditable="true"][data-placeholder*="输入文章标题"], [contenteditable="true"][placeholder*="输入文章标题"], h1[contenteditable="true"], h1',
    contentArea: 'pre.editor__inner[contenteditable="true"], pre.markdown-highlighting[contenteditable="true"], body.htmledit_views[contenteditable="true"], body.cke_editable[contenteditable="true"], div[class*="editor"] [contenteditable="true"], div[class*="editor"], div[class*="ProseMirror"][contenteditable="true"], div[class*="ProseMirror"], div[class*="bytemd"] [contenteditable="true"], div[class*="bytemd"], div[contenteditable="true"][data-placeholder*="请输入正文"], div[contenteditable="true"][aria-label*="正文"], [data-placeholder*="请输入正文"]',
    submitButton: 'button.btn-publish-do',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'input.article-bar__title, pre.editor__inner[contenteditable="true"], pre.markdown-highlighting[contenteditable="true"], h1, div[class*="editor"], div[class*="ProseMirror"], div[class*="bytemd"], iframe', timeoutMs: 15000 },
};
