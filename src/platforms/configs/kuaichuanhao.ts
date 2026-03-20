import type { PlatformConfig } from '@/shared/types';

export const kuaichuanhaoConfig: PlatformConfig = {
  id: 'kuaichuanhao',
  name: '快传号',
  icon: 'kuaichuanhao.png',
  publishUrl: 'https://mp.kuaichuan.com/article/add',
  cookieDomain: '.kuaichuan.com',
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
