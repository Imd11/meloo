import type { PlatformConfig } from '@/shared/types';

export const baijiahaoConfig: PlatformConfig = {
  id: 'baijiahao',
  name: '百家号',
  icon: 'baijiahao.png',
  publishUrl: 'https://baijiahao.baidu.com/builder/rc/edit',
  cookieDomain: '.baidu.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[class*="article-title-input"]',
    contentArea: 'div[class*="edui-body-container"][contenteditable="true"]',
    submitButton: 'button[class*="submit-btn"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="user-avatar"]',
  },
  limits: { textLength: 50000 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[class*="edui-body-container"]', timeoutMs: 10000 },
};
