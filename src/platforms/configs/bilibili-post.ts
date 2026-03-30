import type { PlatformConfig } from '@/shared/types';

export const bilibiliPostConfig: PlatformConfig = {
  id: 'bilibili-post',
  name: 'B站动态',
  icon: 'bilibili-post.png',
  publishUrl: 'https://t.bilibili.com/',
  cookieDomain: '.bilibili.com',
  contentTypes: ['post'],
  selectors: {
    titleInput: 'div[contenteditable="true"][data-placeholder*="好的标题"], div[contenteditable="true"][placeholder*="好的标题"], textarea[placeholder*="好的标题"], textarea[placeholder*="标题"], input[placeholder*="标题"]',
    contentArea: 'div.bili-rich-textarea__inner[contenteditable="true"], textarea[placeholder*="有什么想和大家分享的"], textarea[placeholder*="有什么想和大家分享"], textarea[placeholder*="分享"], textarea[class*="dynamic-editor"], div[contenteditable="true"][data-placeholder*="有什么想和大家分享的"], div[contenteditable="true"][data-placeholder*="有什么想和大家分享"], div[contenteditable="true"][placeholder*="有什么想和大家分享的"], div[contenteditable="true"][placeholder*="有什么想和大家分享"], div[contenteditable="true"][aria-label*="分享"], div[class*="bili-rich-editor"] div[contenteditable="true"]',
    submitButton: 'button[class*="submit-btn"], div[class*="submit-btn"], button[class*="publish"], div[class*="publish"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'a[class*="header-entry-avatar"]',
  },
  limits: { textLength: 2000, imageCount: 9 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'textarea, div[contenteditable="true"], input[type="file"][accept*="image"]', timeoutMs: 15000 },
  execution: {
    mode: 'hybrid',
    internalApi: {
      strategy: 'bilibiliCreateDynamic',
      supportsImages: true,
    },
  },
};
