import type { PlatformConfig } from '@/shared/types';

export const channelsConfig: PlatformConfig = {
  id: 'channels',
  name: '视频号(图文)',
  icon: 'channels.png',
  publishUrl: 'https://channels.weixin.qq.com/platform/post/create',
  cookieDomain: '.weixin.qq.com',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div[class*="input-content"] div[contenteditable="true"], textarea[class*="content-input"]',
    submitButton: 'button[class*="publish-btn"], div[class*="publish-btn"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="user-info"], div[class*="avatar"]',
  },
  limits: { textLength: 1000, imageCount: 9 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[class*="input-content"], textarea[class*="content-input"]', timeoutMs: 10000 },
};
