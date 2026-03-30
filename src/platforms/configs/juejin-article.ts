import type { PlatformConfig } from '@/shared/types';

export const juejinArticleConfig: PlatformConfig = {
  id: 'juejin-article',
  name: '掘金文章',
  icon: 'juejin-article.png',
  publishUrl: 'https://juejin.cn/editor/drafts/new',
  cookieDomain: '.juejin.cn',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[class*="article-title-input"], textarea[class*="article-title-input"], input[placeholder*="标题"], textarea[placeholder*="标题"], h1[contenteditable="true"], div[contenteditable="true"][data-placeholder*="标题"], div[contenteditable="true"][aria-label*="标题"]',
    contentArea: 'div[class*="CodeMirror"] div[contenteditable="true"], div[class*="ProseMirror"][contenteditable="true"], div[class*="bytemd"] [contenteditable="true"], div[class*="editor"] [contenteditable="true"], main [contenteditable="true"], div[role="textbox"][contenteditable="true"]',
    submitButton: 'button[class*="xitu-btn"][class*="publish"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'a[class*="avatar-wrapper"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[class*="CodeMirror"], div[class*="ProseMirror"], div[class*="bytemd"], div[class*="editor"], main [contenteditable="true"]', timeoutMs: 10000 },
};
