import type { PlatformConfig } from '@/shared/types';

export const bilibiliConfig: PlatformConfig = {
  id: 'bilibili',
  name: 'B站专栏',
  icon: 'bilibili.png',
  publishUrl: 'https://member.bilibili.com/platform/upload/text/edit',
  cookieDomain: '.bilibili.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'textarea.title-input__inner, input.title-input__inner, textarea.title-input__inner[placeholder*="建议30字以内"], textarea[placeholder*="请输入标题"], textarea[placeholder*="标题"], input[placeholder*="请输入标题"], input[placeholder*="标题"], [data-placeholder*="请输入标题"], [data-placeholder*="建议30字以内"]',
    contentArea: 'div.tiptap.ProseMirror.eva3-editor[contenteditable="true"], div.editor-container.eva3-web-editor [contenteditable="true"], div.eva3-web-editor [contenteditable="true"], div.editor-container.eva3-web-editor p[data-placeholder*="请输入正文"], div.eva3-web-editor p[data-placeholder*="请输入正文"], p[data-eva3-scoped][data-placeholder*="请输入正文"], p[data-placeholder*="请输入正文"], div[class*="ProseMirror"][contenteditable="true"], div[role="textbox"][contenteditable="true"]',
    submitButton: 'button[class*="submit-btn"], button[class*="publish"], button[title*="发布"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'a[class*="header-entry-avatar"]',
  },
  limits: { textLength: 50000 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'textarea.title-input__inner, div.editor-container.eva3-web-editor, div.eva3-web-editor, p[data-eva3-scoped][data-placeholder*="请输入正文"], p[data-placeholder*="请输入正文"]', timeoutMs: 20000 },
};
