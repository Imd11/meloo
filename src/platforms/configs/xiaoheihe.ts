import type { PlatformConfig } from '@/shared/types';

export const xiaoheiheConfig: PlatformConfig = {
  id: 'xiaoheihe',
  name: '小黑盒',
  icon: 'xiaoheihe.png',
  publishUrl: 'https://www.xiaoheihe.cn/creator/editor/draft/image_text',
  cookieDomain: '.xiaoheihe.cn',
  contentTypes: ['post'],
  selectors: {
    titleInput: 'input[placeholder*="标题"], textarea[placeholder*="标题"], input, textarea',
    contentArea: 'textarea[placeholder*="正文"], textarea[placeholder*="文案"], [contenteditable="true"], textarea',
    submitButton: 'button[class*="post-submit"], button',
    imageUpload: 'input[type="file"][accept*="image"], input[type="file"]',
    loginIndicator: 'div[class*="user-avatar"], header',
  },
  limits: { textLength: 5000, imageCount: 9 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'input[placeholder*="标题"], textarea[placeholder*="正文"], [contenteditable="true"]', timeoutMs: 10000 },
};
