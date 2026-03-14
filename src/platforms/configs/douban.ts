import type { PlatformConfig } from '@/shared/types';

export const doubanConfig: PlatformConfig = {
  id: 'douban',
  name: '豆瓣',
  icon: 'douban.png',
  publishUrl: 'https://www.douban.com/',
  cookieDomain: '.douban.com',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'textarea#isay-cont',
    submitButton: 'button[class*="bn-submit"]',
    loginIndicator: 'a[class*="nav-user-account"]',
  },
  limits: { textLength: 3000 },
  steps: ['fillContent', 'submit'],
  waitCondition: { selector: 'textarea#isay-cont', timeoutMs: 10000 },
};
