import type { PlatformConfig } from '@/shared/types';

export const brunchStoryConfig: PlatformConfig = {
  id: 'brunch-story',
  name: 'Brunch Story',
  icon: 'brunch-story.svg',
  publishUrl: 'https://brunch.co.kr/write',
  cookieDomain: '.brunch.co.kr',
  contentTypes: ['article'],
  selectors: {
    titleInput:
      'h1.cover_title[contenteditable="true"], [contenteditable="true"].cover_title',
    contentArea:
      'div.wrap_body[contenteditable="true"], div[contenteditable="true"]',
    submitButton: 'button, [role="button"]',
    imageUpload: 'input[type="file"][accept*="image"], input[type="file"]',
    loginIndicator: 'img, [class*="profile"], [class*="avatar"]',
  },
  limits: { textLength: 100000, imageCount: 20 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: {
    selector:
      'h1.cover_title[contenteditable="true"], div.wrap_body[contenteditable="true"]',
    timeoutMs: 12000,
  },
};
