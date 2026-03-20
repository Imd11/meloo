import type { PlatformConfig } from '@/shared/types';

export const workImConfig: PlatformConfig = {
  id: 'work-im',
  name: '飞书群/企微/钉钉',
  icon: 'work-im.png',
  publishUrl: 'https://www.feishu.cn/',
  cookieDomain: '.feishu.cn',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div[class*="im-input"] div[contenteditable="true"], div[class*="send-box"] div[contenteditable="true"]',
    submitButton: 'button[class*="send-btn"]',
    loginIndicator: 'div[class*="user-avatar"]',
  },
  limits: { textLength: 10000 },
  steps: ['fillContent', 'submit'],
  waitCondition: { selector: 'div[contenteditable="true"]', timeoutMs: 10000 },
};
