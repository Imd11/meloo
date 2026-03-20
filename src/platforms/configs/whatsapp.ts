import type { PlatformConfig } from '@/shared/types';

export const whatsappConfig: PlatformConfig = {
  id: 'whatsapp',
  name: 'WhatsApp',
  icon: 'channels.png',
  publishUrl: 'https://web.whatsapp.com/',
  cookieDomain: '.whatsapp.com',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div[contenteditable="true"], textarea',
    submitButton: 'button, [role="button"]',
    imageUpload: 'input[type="file"][accept*="image"], input[type="file"]',
    loginIndicator: 'canvas, img, [data-testid*="avatar"]',
  },
  limits: { textLength: 4096, imageCount: 30 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[contenteditable="true"], textarea', timeoutMs: 10000 },
};
