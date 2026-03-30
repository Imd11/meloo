import type { PlatformConfig } from '@/shared/types';

export const sspaiConfig: PlatformConfig = {
  id: 'sspai',
  name: '少数派',
  icon: 'sspai.png',
  publishUrl: 'https://sspai.com/write',
  cookieDomain: '.sspai.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[placeholder*="请输入标题"], textarea[placeholder*="请输入标题"], input[placeholder*="标题"], textarea[placeholder*="标题"], div[contenteditable="true"][data-placeholder*="请输入标题"], div[contenteditable="true"][aria-label*="请输入标题"], h1[contenteditable="true"], h1',
    contentArea: 'div[class*="ProseMirror"][contenteditable="true"], div[class*="editor"] [contenteditable="true"], div[class*="ProseMirror"], div[class*="editor"], div[contenteditable="true"][data-placeholder*="请输入正文"], div[contenteditable="true"][placeholder*="请输入正文"], div[contenteditable="true"][aria-label*="请输入正文"], div[role="textbox"][contenteditable="true"], [data-placeholder*="请输入正文"], [aria-label*="请输入正文"]',
    submitButton: 'button[class*="publish"]',
    loginIndicator: 'img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'h1, div[class*="ProseMirror"], div[class*="editor"] [contenteditable="true"], div[contenteditable="true"][data-placeholder*="请输入正文"], [data-placeholder*="请输入正文"]', timeoutMs: 10000 },
};
