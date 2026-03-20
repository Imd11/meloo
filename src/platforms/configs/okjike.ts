import type { PlatformConfig } from '@/shared/types';

export const okjikeConfig: PlatformConfig = {
  id: 'okjike',
  name: '即刻',
  icon: 'okjike.png',
  publishUrl: 'https://web.okjike.com/',
  cookieDomain: '.okjike.com',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'textarea, div[role="textbox"], div[contenteditable="true"]',
    submitButton: 'button',
    imageUpload: 'input[type="file"][accept="image/png,image/jpeg,video/mp4"]',
    loginIndicator: 'div[class*="user-avatar"]',
  },
  limits: { textLength: 3000, imageCount: 9 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  execution: {
    mode: 'dom',
    preserveReusableTab: true,
  },
  waitCondition: { selector: 'div[class*="editor"]', timeoutMs: 10000 },
};
