import type { PlatformConfig } from '@/shared/types';

export const doubanConfig: PlatformConfig = {
  id: 'douban',
  name: '豆瓣',
  icon: 'douban.png',
  publishUrl: 'https://www.douban.com/',
  cookieDomain: '.douban.com',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div.DRE-inputor.DRE-root[contenteditable="true"][data-lexical-editor="true"], .ProseMirror[contenteditable="true"], div[role="textbox"], div[contenteditable="true"][data-placeholder*="此刻你想要分享"], div[contenteditable="true"][placeholder*="此刻你想要分享"], div[contenteditable="true"], textarea#isay-cont, textarea[placeholder*="此刻你想要分享"], textarea[placeholder*="分享"]',
    submitButton: 'button[class*="bn-submit"], input[type="submit"][value*="发布"], a[class*="bn-submit"]',
    loginIndicator: 'a[class*="nav-user-account"]',
  },
  limits: { textLength: 3000 },
  steps: ['fillContent', 'submit'],
  waitCondition: { selector: 'div.DRE-inputor.DRE-root[contenteditable="true"][data-lexical-editor="true"], .ProseMirror[contenteditable="true"], div[role="textbox"], div[contenteditable="true"][data-placeholder*="此刻你想要分享"], div[contenteditable="true"][placeholder*="此刻你想要分享"], textarea#isay-cont, textarea[placeholder*="此刻你想要分享"]', timeoutMs: 10000 },
};
