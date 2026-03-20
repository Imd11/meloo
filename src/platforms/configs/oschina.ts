import type { PlatformConfig } from '@/shared/types';

export const oschinaConfig: PlatformConfig = {
  id: 'oschina',
  name: 'OSChina',
  icon: 'oschina.png',
  // 中间 URL：OSChina 会把已登录用户重定向到 /u/{uid}/
  publishUrl: 'https://my.oschina.net/',
  publishUrlResolver: {
    urlPattern: '/u/(\\d+)',
    urlTemplate: 'https://my.oschina.net/u/{value}/blog/ai-write',
  },
  cookieDomain: '.oschina.net',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[placeholder*="标题"]',
    contentArea: 'div.CodeMirror-code',
    submitButton: 'button[class*="publish"]',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'div.CodeMirror', timeoutMs: 10000 },
};
