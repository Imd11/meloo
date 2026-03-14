import type { PlatformConfig } from '@/shared/types';

export const dedaoConfig: PlatformConfig = {
  id: 'dedao',
  name: '得到',
  icon: 'dedao.png',
  publishUrl: 'https://www.dedao.cn/',
  cookieDomain: '.dedao.cn',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[class*="title-input"]',
    contentArea: 'div[class*="editor-content"] div[contenteditable="true"]',
    submitButton: 'button[class*="publish-btn"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="user-info"]',
  },
  limits: { textLength: 50000 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[class*="editor-content"]', timeoutMs: 10000 },
};
