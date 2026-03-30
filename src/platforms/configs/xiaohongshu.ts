import type { PlatformConfig } from '@/shared/types';

export const xiaohongshuConfig: PlatformConfig = {
  id: 'xiaohongshu',
  name: '小红书长文',
  icon: 'xiaohongshu.png',
  publishUrl: 'https://creator.xiaohongshu.com/publish/publish?from=menu&target=article',
  cookieDomain: '.xiaohongshu.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'textarea.d-text[placeholder*="输入标题"], textarea[placeholder*="输入标题"]',
    contentArea:
      'div.tiptap.ProseMirror[contenteditable="true"], p[data-placeholder*="输入文字"], div[class*="contentEditor"] div[contenteditable="true"], textarea[placeholder*="正文"], textarea[placeholder*="内容"], textarea[placeholder*="描述"], div[contenteditable="true"][data-placeholder*="正文"], div[contenteditable="true"][placeholder*="正文"], div[contenteditable="true"][aria-label*="正文"], div[contenteditable="true"][data-placeholder*="描述"], div[role="textbox"][contenteditable="true"]',
    submitButton: 'button[class*="publishBtn"], button[class*="submit"], button[class*="publish"], button[type="button"]',
    imageUpload: 'input[type="file"][accept*="image"], input[type="file"]',
    loginIndicator: 'div[class*="userInfo"]',
  },
  limits: { textLength: 1000, imageCount: 18 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: {
    selector:
      'textarea.d-text[placeholder*="输入标题"], div.tiptap.ProseMirror[contenteditable="true"], p[data-placeholder*="输入文字"], input[type="file"]',
    timeoutMs: 10000,
  },
};
