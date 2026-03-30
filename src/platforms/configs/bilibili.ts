import type { PlatformConfig } from '@/shared/types';

export const bilibiliConfig: PlatformConfig = {
  id: 'bilibili',
  name: 'B站专栏',
  icon: 'bilibili.png',
  publishUrl: 'https://member.bilibili.com/platform/upload/text/new-edit',
  cookieDomain: '.bilibili.com',
  tabReuseUrlPatterns: ['*://member.bilibili.com/platform/upload/text/new-edit*', '*://member.bilibili.com/platform/upload/text/edit*'],
  contentTypes: ['article'],
  selectors: {
    titleInput: 'textarea.title-input__inner[placeholder*="建议30字以内"], textarea.title-input__inner, input.title-input__inner, textarea[placeholder*="请输入标题"], input[placeholder*="请输入标题"]',
    contentArea: 'div.tiptap.ProseMirror.eva3-editor[contenteditable="true"], div.tiptap.ProseMirror[contenteditable="true"], p[data-eva3-scoped][data-placeholder*="请输入正文"], p[data-placeholder*="请输入正文"], div[role="textbox"][contenteditable="true"]',
    submitButton: 'button[class*="submit-btn"], button[class*="publish"], button[title*="发布"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'a[class*="header-entry-avatar"]',
  },
  limits: { textLength: 50000 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'textarea.title-input__inner, div.tiptap.ProseMirror.eva3-editor[contenteditable="true"], p[data-eva3-scoped][data-placeholder*="请输入正文"], p[data-placeholder*="请输入正文"]', timeoutMs: 20000 },
  execution: {
    mode: 'dom',
    preserveReusableTab: true,
  },
};
