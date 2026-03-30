import type { PlatformConfig } from '@/shared/types';

export const juejinPostConfig: PlatformConfig = {
  id: 'juejin-post',
  name: '掘金沸点',
  icon: 'juejin-post.png',
  publishUrl: 'https://juejin.cn/pins',
  cookieDomain: '.juejin.cn',
  contentTypes: ['post'],
  selectors: {
    contentArea:
      'div[class*="pin-editor"] textarea, div[class*="pin-editor"] div[contenteditable="true"], div[contenteditable="true"][data-placeholder*="沸点"], div[contenteditable="true"][placeholder*="沸点"], div[contenteditable="true"][data-placeholder*="分享"], div[contenteditable="true"][placeholder*="分享"], div[role="textbox"][contenteditable="true"]',
    submitButton: 'button[class*="pin-submit"], button[class*="submit"], button[class*="publish"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'a[class*="avatar-wrapper"]',
  },
  limits: { textLength: 1000, imageCount: 9 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: {
    selector:
      'div[class*="pin-editor"], div[contenteditable="true"][data-placeholder*="沸点"], div[contenteditable="true"][placeholder*="沸点"]',
    timeoutMs: 10000,
  },
};
