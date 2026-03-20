import type { PlatformConfig } from '@/shared/types';

export const weiboArticleConfig: PlatformConfig = {
  id: 'weibo-article',
  name: '微博文章',
  icon: 'weibo-article.png',
  publishUrl: 'https://card.weibo.com/article/v5/editor#/draft',
  cookieDomain: '.weibo.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[class*="title"], input[placeholder*="标题"], textarea[placeholder*="标题"], [contenteditable="true"][data-placeholder*="标题"], [contenteditable="true"][placeholder*="标题"]',
    contentArea: 'div[class*="editor"][contenteditable="true"], div[class*="ql-editor"][contenteditable="true"], div[class*="ProseMirror"][contenteditable="true"], div[contenteditable="true"][data-placeholder*="正文"], div[contenteditable="true"][aria-label*="正文"]',
    submitButton: 'button[class*="publish"], button[class*="submit"], button[title*="发布"]',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'div[class*="editor"][contenteditable="true"]', timeoutMs: 10000 },
};
