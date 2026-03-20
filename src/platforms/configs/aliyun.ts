import type { PlatformConfig } from '@/shared/types';

export const aliyunConfig: PlatformConfig = {
  id: 'aliyun',
  name: '阿里云',
  icon: 'aliyun.png',
  publishUrl: 'https://developer.aliyun.com/article/create',
  cookieDomain: '.aliyun.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[placeholder*="标题"]',
    contentArea: 'div[class*="ql-editor"][contenteditable="true"]',
    submitButton: 'button[class*="submit"]',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'div[class*="ql-editor"]', timeoutMs: 10000 },
};
