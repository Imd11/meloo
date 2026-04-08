import type { PlatformConfig } from '@/shared/types';

export const wechatConfig: PlatformConfig = {
  id: 'wechat',
  name: '微信公众号',
  icon: 'wechat.png',
  publishUrl: 'https://mp.weixin.qq.com/',
  publishUrlResolver: {
    urlPattern: '[?&]token=(\\d+)',
    urlTemplate: 'https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit&isNew=1&type=10&token={value}&lang=zh_CN&timestamp={timestamp}',
  },
  tabReuseUrlPatterns: ['*://mp.weixin.qq.com/*'],
  cookieDomain: '.qq.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input#title, textarea#title, input[placeholder*="标题"], textarea[placeholder*="标题"], div[contenteditable="true"][data-placeholder*="标题"], div[contenteditable="true"][placeholder*="标题"], div[contenteditable="true"][aria-label*="标题"], h1[contenteditable="true"]',
    contentArea: 'body[contenteditable="true"], div#ueditor_0[contenteditable="true"], div[contenteditable="true"][data-placeholder*="从这里开始写正文"], div[contenteditable="true"][placeholder*="从这里开始写正文"], div[contenteditable="true"][aria-label*="从这里开始写正文"], div[contenteditable="true"][data-placeholder*="正文"], div[contenteditable="true"][placeholder*="正文"], div[contenteditable="true"][aria-label*="正文"], div[contenteditable="true"][data-placeholder*="内容"], div[contenteditable="true"][placeholder*="内容"], div[contenteditable="true"][data-placeholder*="描述"], div[contenteditable="true"][placeholder*="描述"], div[role="textbox"][contenteditable="true"], p[data-placeholder*="从这里开始写正文"], p[data-placeholder*="正文"], div[data-placeholder*="从这里开始写正文"], div[data-placeholder*="正文"], textarea[placeholder*="内容"], textarea[placeholder*="正文"]',
    submitButton: 'a#js_send',
    coverImageUpload: 'input[type="file"][accept*="image"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="weui-desktop-account"]',
  },
  limits: { textLength: 50000 },
  steps: ['fillTitle', 'fillContent', 'uploadCoverImage', 'uploadImages', 'submit'],
  waitCondition: { selector: 'input#title, textarea#title, div#ueditor_0, body[contenteditable="true"], iframe, div[contenteditable="true"][data-placeholder*="从这里开始写正文"], p[data-placeholder*="从这里开始写正文"], div[contenteditable="true"][data-placeholder*="正文"], div[contenteditable="true"][data-placeholder*="内容"]', timeoutMs: 15000 },
  execution: {
    mode: 'dom',
    preserveReusableTab: true,
  },
};
