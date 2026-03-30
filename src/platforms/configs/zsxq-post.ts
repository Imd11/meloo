import type { PlatformConfig } from '@/shared/types';

export const zsxqPostConfig: PlatformConfig = {
  id: 'zsxq-post',
  name: '知识星球动态',
  icon: 'zsxq.png',
  publishUrl: 'https://wx.zsxq.com/group/',
  cookieDomain: '.zsxq.com',
  tabReuseUrlPatterns: ['*://wx.zsxq.com/group/*', '*://wx.zsxq.com/dweb2/index/group/*'],
  contentTypes: ['post'],
  selectors: {
    contentArea:
      'div.ql-editor[contenteditable="true"], div[class*="ql-editor"][contenteditable="true"], div[contenteditable="true"][data-placeholder*="点击发表主题"], div[contenteditable="true"][placeholder*="点击发表主题"], div[contenteditable="true"][aria-label*="点击发表主题"], div[contenteditable="true"][data-placeholder*="发表主题"], div[role="textbox"][contenteditable="true"]',
    submitButton: 'button[class*="submit-btn"], button[class*="publish"], button[class*="submit"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="user-info"]',
  },
  limits: { textLength: 10000, imageCount: 9 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: {
    selector:
      'div[class*="ql-editor"], div[contenteditable="true"][data-placeholder*="点击发表主题"], div[contenteditable="true"][placeholder*="点击发表主题"]',
    timeoutMs: 10000,
  },
  execution: {
    mode: 'dom',
    preserveReusableTab: true,
  },
  targetSelection: {
    required: true,
    placeholder: '请选择星球',
    fetchKey: 'zsxq',
  },
};
