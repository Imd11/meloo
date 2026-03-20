import type { PlatformConfig } from '@/shared/types';

export const zhihuThoughtConfig: PlatformConfig = {
  id: 'zhihu-thought',
  name: '知乎·想法',
  icon: 'zhihu-thought.png',
  publishUrl: 'https://www.zhihu.com/',
  cookieDomain: '.zhihu.com',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div.public-DraftEditor-content[contenteditable="true"], div.DraftEditor-editorContainer div[contenteditable="true"], textarea[placeholder*="分享此刻的想法"], div[contenteditable="true"][data-placeholder*="分享此刻的想法"], div[contenteditable="true"][placeholder*="分享此刻的想法"], div[contenteditable="true"][aria-label*="分享此刻的想法"], div[role="textbox"][contenteditable="true"][aria-placeholder*="分享此刻的想法"]',
    submitButton: 'button[class*="PublishButton"], button[class*="publish"], button[class*="Submit"], button[class*="send"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="AppHeader-userInfo"]',
  },
  limits: { textLength: 1000, imageCount: 9 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[contenteditable="true"], input[type="file"][accept*="image"]', timeoutMs: 15000 },
};
