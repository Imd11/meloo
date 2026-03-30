import type { PlatformConfig } from '@/shared/types';

export const baijiahaoArticleConfig: PlatformConfig = {
  id: 'baijiahao-article',
  name: '百家号文章',
  icon: 'baijiahao.png',
  publishUrl: 'https://baijiahao.baidu.com/builder/rc/edit?type=news',
  cookieDomain: '.baidu.com',
  tabReuseUrlPatterns: ['*://baijiahao.baidu.com/builder/rc/edit?type=news*', '*://baijiahao.baidu.com/builder/rc/edit'],
  contentTypes: ['article'],
  selectors: {
    titleInput: 'div[data-lexical-editor="true"][contenteditable="true"], div[class*="editor"][data-lexical-editor="true"][contenteditable="true"]',
    contentArea: 'body.view.news-editor-pc[contenteditable="true"], body[contenteditable="true"], p[data-diagnose-id]',
    submitButton: 'button[class*="submit-btn"], button[class*="publish"], button[title*="发布"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="user-avatar"]',
  },
  limits: { textLength: 50000 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[data-lexical-editor="true"][contenteditable="true"], body.view.news-editor-pc[contenteditable="true"], iframe', timeoutMs: 20000 },
  execution: {
    mode: 'dom',
    preserveReusableTab: true,
  },
};
