import type { PlatformConfig } from '@/shared/types';

export const juejinPostConfig: PlatformConfig = {
  id: 'juejin-post',
  name: '掘金沸点',
  icon: 'juejin-post.png',
  publishUrl: 'https://juejin.cn/pins',
  cookieDomain: '.juejin.cn',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div[class*="pin-editor"] textarea',
    submitButton: 'button[class*="pin-submit"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'a[class*="avatar-wrapper"]',
  },
  limits: { textLength: 1000, imageCount: 9 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[class*="pin-editor"]', timeoutMs: 10000 },
};
