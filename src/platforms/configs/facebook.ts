import type { PlatformConfig } from '@/shared/types';

export const facebookConfig: PlatformConfig = {
  id: 'facebook',
  name: 'Facebook',
  icon: 'facebook.png',
  publishUrl: 'https://www.facebook.com/',
  cookieDomain: '.facebook.com',
  contentTypes: ['post'],
  tabReuseUrlPatterns: ['*://www.facebook.com/*', '*://facebook.com/*'],
  selectors: {
    preClickTrigger: 'div[role="button"][tabindex="0"] span, [aria-label="Create a post"], [aria-label="创建帖子"], [aria-label="建立貼文"]',
    contentArea: 'div[data-lexical-editor="true"][role="textbox"][contenteditable="true"], div[role="textbox"][contenteditable="true"]',
    submitButton: 'div[aria-label="Post"][role="button"], div[aria-label="发帖"][role="button"], div[aria-label="發佈"][role="button"]',
    imageUpload: 'input[type="file"][accept*="image/*,image/heif,image/heic"], input[type="file"][accept*="image/heif"], input[type="file"][accept*="image/*"]',
    loginIndicator: 'div[aria-label="Account"], div[aria-label="帐户"], div[aria-label="帳號"]',
  },
  limits: { textLength: 63206, imageCount: 10 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  execution: {
    mode: 'dom',
    preserveReusableTab: true,
  },
  waitCondition: { selector: 'div[role="textbox"]', timeoutMs: 10000 },
};
