import type { PlatformConfig } from '@/shared/types';

export const jianshuConfig: PlatformConfig = {
  id: 'jianshu',
  name: '简书',
  icon: 'jianshu.png',
  publishUrl: 'https://www.jianshu.com/writer',
  cookieDomain: '.jianshu.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'textarea.title',
    contentArea: 'div.ProseMirror',
    submitButton: 'div.btn.btn-success.publish-btn',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'div.ProseMirror', timeoutMs: 10000 },
};
