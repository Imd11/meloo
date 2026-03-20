import type { PlatformConfig } from '@/shared/types';

export const dedaoConfig: PlatformConfig = {
  id: 'dedao',
  name: '得到',
  icon: 'dedao.png',
  publishUrl: 'https://www.dedao.cn/',
  cookieDomain: '.dedao.cn',
  contentTypes: ['post', 'article'],
  selectors: {
    titleInput: 'input[class*="title-input"]',
    contentArea: '#richEditor, textarea[placeholder*="分享"], textarea[placeholder*="想法"], textarea[placeholder*="说点什么"], div[contenteditable="true"][data-placeholder*="分享"], div[contenteditable="true"][placeholder*="分享"], div[contenteditable="true"][aria-label*="分享"], div[role="textbox"][contenteditable="true"], div.editor-content.rich-editor[contenteditable="true"], div[class*="editor-content"][contenteditable="true"], div[class*="editor-content"] div[contenteditable="true"]',
    submitButton: 'button[class*="publish-btn"], button[class*="submit"], button[class*="post"], div[role="button"][aria-label*="发布"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="user-info"]',
  },
  limits: { textLength: 50000 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'textarea, div[contenteditable="true"], input[type="file"][accept*="image"]', timeoutMs: 15000 },
};
