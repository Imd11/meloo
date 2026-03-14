import type { PlatformConfig } from '@/shared/types';

export const zhihuConfig: PlatformConfig = {
  id: 'zhihu',
  name: '知乎',
  icon: 'zhihu.png',
  publishUrl: 'https://zhuanlan.zhihu.com/write',
  cookieDomain: '.zhihu.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'textarea[placeholder*="请输入标题"]',
    contentArea: 'div.ProseMirror[contenteditable="true"]',
    submitButton: 'button[class*="PublishPanel-stepOneButton"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'a[class*="AppHeader-profileAvatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div.ProseMirror', timeoutMs: 10000 },
};
