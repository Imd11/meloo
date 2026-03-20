import type { PlatformConfig } from '@/shared/types';

export const baijiahaoConfig: PlatformConfig = {
  id: 'baijiahao',
  name: '百家号',
  icon: 'baijiahao.png',
  publishUrl: 'https://baijiahao.baidu.com/builder/rc/edit',
  cookieDomain: '.baidu.com',
  contentTypes: ['post', 'article'],
  selectors: {
    titleInput: 'div[data-lexical-editor="true"][contenteditable="true"], div[class*="editor"][data-lexical-editor="true"][contenteditable="true"], input[class*="article-title-input"], input[placeholder*="标题"], textarea[placeholder*="标题"], input[placeholder*="请输入标题"], textarea[placeholder*="请输入标题"], input[aria-label*="标题"], textarea[aria-label*="标题"], p[dir="auto"]',
    contentArea: 'body.view.news-editor-pc[contenteditable="true"], body[contenteditable="true"], div[class*="edui-body-container"][contenteditable="true"], div[class*="ProseMirror"][contenteditable="true"], div[class*="editor-main"] [contenteditable="true"], div[class*="editor-body"] [contenteditable="true"], div[class*="editor-main"] p[data-diagnose-id], div[class*="editor-body"] p[data-diagnose-id], p[data-diagnose-id], div[class*="editor"][contenteditable="true"], div[contenteditable="true"][data-placeholder*="正文"], div[contenteditable="true"][aria-label*="正文"], div[contenteditable="true"][placeholder*="正文"], div[role="textbox"][contenteditable="true"]',
    submitButton: 'button[class*="submit-btn"], button[class*="publish"], button[title*="发布"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="user-avatar"]',
  },
  limits: { textLength: 50000 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[data-lexical-editor="true"][contenteditable="true"], div[class*="edui-body-container"], div[class*="ProseMirror"], div[class*="editor-main"], div[class*="editor-body"], iframe, div[class*="editor"][contenteditable="true"]', timeoutMs: 20000 },
};
