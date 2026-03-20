import type { PlatformConfig } from '@/shared/types';

export const wechatPostConfig: PlatformConfig = {
  id: 'wechat-post',
  name: '微信公众号(图文)',
  icon: 'wechat.png',
  publishUrl: 'https://mp.weixin.qq.com/',
  publishUrlResolver: {
    urlPattern: '[?&]token=(\\d+)',
    urlTemplate: 'https://mp.weixin.qq.com/cgi-bin/appmsg?action=edit&type=77&lang=zh_CN&token={value}',
  },
  tabReuseUrlPatterns: ['*://mp.weixin.qq.com/*'],
  cookieDomain: '.qq.com',
  contentTypes: ['post'],
  selectors: {
    titleInput: 'input#title',
    contentArea: 'div#ueditor_0[contenteditable="true"]',
    submitButton: 'a#js_send',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="weui-desktop-account"]',
  },
  limits: { textLength: 50000 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div#ueditor_0', timeoutMs: 15000 },
  execution: {
    mode: 'dom',
    preserveReusableTab: true,
  },
};
