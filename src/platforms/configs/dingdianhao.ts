import type { PlatformConfig } from '@/shared/types';

export const dingdianhaoConfig: PlatformConfig = {
  id: 'dingdianhao',
  name: '顶端号',
  icon: 'dingdianhao.png',
  publishUrl: 'https://mp.dingdian.cn/article/create',
  cookieDomain: '.dingdian.cn',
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
