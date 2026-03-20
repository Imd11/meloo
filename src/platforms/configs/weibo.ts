import type { PlatformConfig } from '@/shared/types';

export const weiboConfig: PlatformConfig = {
  id: 'weibo',
  name: '微博',
  icon: 'weibo.png',
  publishUrl: 'https://weibo.com/',
  cookieDomain: '.weibo.com',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'textarea[class*="Form_input"], textarea[class*="Compose_input"], textarea[placeholder*="分享"]',
    submitButton: 'button[class*="Form_btn"], button[class*="Compose_btn"], button[class*="woo-button-main"]',
    imageUpload: 'input._file_hqmwy_20[type="file"], input[type="file"][accept*="image"]',
    loginIndicator: 'a[href*="/profile"]',
    // After posting, WooUI toast appears briefly
    successIndicator: '[class*="woo-toast-main"], [class*="toast-success"]',
  },
  limits: { textLength: 2000, imageCount: 9 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  execution: {
    mode: 'dom',
    preserveReusableTab: true,
  },
  successProbe: 'weiboCreatePost',
  successTimeoutMs: 12_000,
  tabReuseUrlPatterns: ['*://*.weibo.com/*', '*://*.weibo.cn/*'],
  waitCondition: { selector: 'textarea[class*="Form_input"], textarea[class*="Compose_input"]', timeoutMs: 10000 },
};
