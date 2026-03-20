import type { PlatformConfig } from '@/shared/types';

export const sohuConfig: PlatformConfig = {
  id: 'sohu',
  name: '搜狐号',
  icon: 'sohu.png',
  publishUrl: 'https://mp.sohu.com/mpfe/v4/contentManagement/news/addarticle?spm=smmp.articlelist.0.0&contentStatus=2',
  cookieDomain: '.sohu.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[class*="title"], input[placeholder*="标题"], textarea[placeholder*="标题"], [contenteditable="true"][data-placeholder*="标题"], [contenteditable="true"][placeholder*="标题"]',
    contentArea: 'div[class*="ql-editor"][contenteditable="true"], div[class*="ProseMirror"][contenteditable="true"], div[class*="editor"][contenteditable="true"], div[contenteditable="true"][data-placeholder*="正文"], div[contenteditable="true"][aria-label*="正文"]',
    submitButton: 'button[class*="publish"], button[class*="submit"], button[title*="发布"]',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'div[class*="ql-editor"]', timeoutMs: 10000 },
};
