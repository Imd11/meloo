import type { PlatformConfig } from '@/shared/types';

export const instagramConfig: PlatformConfig = {
  id: 'instagram',
  name: 'Instagram',
  icon: 'instagram.png',
  publishUrl: 'https://www.instagram.com/',
  cookieDomain: '.instagram.com',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'textarea[aria-label="Write a caption..."]',
    submitButton: 'button[class*="share"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'a[href*="/direct/inbox"]',
  },
  limits: { textLength: 2200, imageCount: 10 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'textarea[aria-label="Write a caption..."]', timeoutMs: 10000 },
};
