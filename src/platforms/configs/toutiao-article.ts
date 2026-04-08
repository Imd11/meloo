import type { PlatformConfig } from '@/shared/types';

export const toutiaoArticleConfig: PlatformConfig = {
  id: 'toutiao-article',
  name: '头条号',
  icon: 'toutiao-article.png',
  publishUrl: 'https://mp.toutiao.com/profile_v4/graphic/publish',
  cookieDomain: '.toutiao.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[class*="title-input"], input[placeholder*="文章标题"], textarea[placeholder*="文章标题"], [contenteditable="true"][data-placeholder*="文章标题"], [contenteditable="true"][placeholder*="文章标题"]',
    contentArea: 'div[class*="ProseMirror"]',
    submitButton: 'button[class*="submit-btn"]',
    coverImageUpload: 'input[type="file"][accept*="image"], input[type="file"]',
    successIndicator: 'div[class*="toast"], div[class*="message"], div[class*="notice"], div[role="alert"]',
    loginIndicator: 'div[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'uploadCoverImage', 'submit'],
  waitCondition: { selector: 'div[class*="ProseMirror"]', timeoutMs: 10000 },
};
