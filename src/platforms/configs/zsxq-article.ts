import type { PlatformConfig } from '@/shared/types';

export const zsxqArticleConfig: PlatformConfig = {
  id: 'zsxq-article',
  name: '知识星球文章',
  icon: 'zsxq.png',
  publishUrl: 'https://wx.zsxq.com/',
  cookieDomain: '.zsxq.com',
  tabReuseUrlPatterns: ['*://wx.zsxq.com/article*'],
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[placeholder*="请在这里输入标题"], input[class*="title"]',
    contentArea:
      'div.ql-editor[contenteditable="true"], div[class*="ql-editor"][contenteditable="true"], div[contenteditable="true"][data-placeholder*="从这里开始输入正文"], div[role="textbox"][contenteditable="true"]',
    submitButton: 'button[class*="submit-btn"], button[class*="publish"], button[class*="submit"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="user-info"]',
  },
  limits: { textLength: 10000, imageCount: 9 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: {
    selector:
      'div[class*="ql-editor"], div[contenteditable="true"][data-placeholder*="从这里开始输入正文"]',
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
