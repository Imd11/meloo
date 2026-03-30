import type { PlatformConfig } from '@/shared/types';

export const wechatPostConfig: PlatformConfig = {
  id: 'wechat-post',
  name: '微信公众号(图文)',
  icon: 'wechat.png',
  publishUrl: 'https://mp.weixin.qq.com/',
  publishUrlResolver: {
    urlPattern: '[?&]token=(\\d+)',
    urlTemplate: 'https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit&isNew=1&type=77&createType=8&token={value}&lang=zh_CN&timestamp={timestamp}',
  },
  tabReuseUrlPatterns: ['*://mp.weixin.qq.com/*'],
  cookieDomain: '.qq.com',
  contentTypes: ['post'],
  selectors: {
    titleInput: 'input#title, textarea#title, input[placeholder*="标题"], textarea[placeholder*="标题"], div[contenteditable="true"][data-placeholder*="标题"], div[contenteditable="true"][placeholder*="标题"], div[contenteditable="true"][aria-label*="标题"]',
    contentArea: 'div.ProseMirror[contenteditable="true"], body[contenteditable="true"], div#ueditor_0[contenteditable="true"], div[contenteditable="true"][data-placeholder*="描述"], div[contenteditable="true"][placeholder*="描述"], div[contenteditable="true"][data-placeholder*="内容"], div[contenteditable="true"][placeholder*="内容"], div[role="textbox"][contenteditable="true"], textarea[placeholder*="描述"], textarea[placeholder*="内容"]',
    submitButton: 'a#js_send',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="weui-desktop-account"]',
  },
  limits: { textLength: 50000 },
  steps: ['uploadImages', 'fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'textarea#title, input[placeholder*="标题"], textarea[placeholder*="标题"], div.ProseMirror[contenteditable="true"], body[contenteditable="true"], div#ueditor_0, textarea[placeholder*="描述"]', timeoutMs: 15000 },
  execution: {
    mode: 'dom',
    preserveReusableTab: true,
  },
};
