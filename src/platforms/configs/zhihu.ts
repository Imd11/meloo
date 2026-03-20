import type { PlatformConfig } from '@/shared/types';

export const zhihuConfig: PlatformConfig = {
  id: 'zhihu',
  name: '知乎',
  icon: 'zhihu.png',
  publishUrl: 'https://zhuanlan.zhihu.com/write',
  cookieDomain: '.zhihu.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'textarea[placeholder*="请输入标题"], input[placeholder*="请输入标题"], input[placeholder*="标题"], textarea[placeholder*="标题"], [contenteditable="true"][data-placeholder*="标题"]',
    contentArea: 'div.ProseMirror[contenteditable="true"], div[class*="DraftEditor-editorContainer"] [contenteditable="true"], div[class*="RichText"] [contenteditable="true"], div[contenteditable="true"][data-placeholder*="正文"], div[contenteditable="true"][aria-label*="正文"]',
    submitButton: 'button[class*="PublishPanel-stepOneButton"], button[class*="PublishPanel"], button[title*="发布"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'a[class*="AppHeader-profileAvatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div.ProseMirror, div[class*="DraftEditor-editorContainer"], div[class*="RichText"]', timeoutMs: 15000 },
};
