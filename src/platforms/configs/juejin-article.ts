import type { PlatformConfig } from '@/shared/types';

export const juejinArticleConfig: PlatformConfig = {
  id: 'juejin-article',
  name: '掘金文章',
  icon: 'juejin-article.png',
  publishUrl: 'https://juejin.cn/editor/drafts/new',
  cookieDomain: '.juejin.cn',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[class*="article-title-input"]',
    contentArea: 'div[class*="CodeMirror"] div[contenteditable="true"]',
    submitButton: 'button[class*="xitu-btn"][class*="publish"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'a[class*="avatar-wrapper"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[class*="CodeMirror"]', timeoutMs: 10000 },
};
