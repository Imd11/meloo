import type { PlatformConfig } from '@/shared/types';

export const baijiahaoPostConfig: PlatformConfig = {
  id: 'baijiahao-post',
  name: '百家号动态',
  icon: 'baijiahao.png',
  publishUrl: 'https://baijiahao.baidu.com/builder/rc/edit?type=events',
  cookieDomain: '.baidu.com',
  tabReuseUrlPatterns: ['*://baijiahao.baidu.com/builder/rc/edit?type=events*', '*://baijiahao.baidu.com/builder/rc/edit'],
  contentTypes: ['post'],
  selectors: {
    contentArea: 'body[contenteditable="true"], div[contenteditable="true"], p[data-diagnose-id]',
    submitButton: 'button[class*="submit-btn"], button[class*="publish"], button[title*="发布"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="user-avatar"]',
  },
  limits: { textLength: 50000 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'body[contenteditable="true"], div[contenteditable="true"], iframe', timeoutMs: 20000 },
  execution: {
    mode: 'dom',
    preserveReusableTab: true,
  },
};
