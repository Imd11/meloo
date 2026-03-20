import type { PlatformConfig } from '@/shared/types';

export const telegramConfig: PlatformConfig = {
  id: 'telegram',
  name: 'Telegram',
  icon: 'channels.png',
  publishUrl: 'https://web.telegram.org/a/',
  cookieDomain: '.telegram.org',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div[contenteditable="true"], textarea',
    submitButton: 'button, [role="button"]',
    imageUpload: 'input[type="file"][accept*="image"], input[type="file"]',
    loginIndicator: 'canvas, img, [class*="avatar"]',
  },
  limits: { textLength: 4096, imageCount: 10 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[contenteditable="true"], textarea', timeoutMs: 10000 },
};
