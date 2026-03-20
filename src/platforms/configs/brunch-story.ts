import type { PlatformConfig } from '@/shared/types';

export const brunchStoryConfig: PlatformConfig = {
  id: 'brunch-story',
  name: 'Brunch Story',
  icon: 'medium.png',
  publishUrl: 'https://brunch.co.kr/write',
  cookieDomain: '.brunch.co.kr',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'input[placeholder*="제목"], textarea[placeholder*="제목"], input, textarea',
    contentArea: 'div[contenteditable="true"], textarea',
    submitButton: 'button, [role="button"]',
    imageUpload: 'input[type="file"][accept*="image"], input[type="file"]',
    loginIndicator: 'img, [class*="profile"], [class*="avatar"]',
  },
  limits: { textLength: 100000, imageCount: 20 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'input, textarea, div[contenteditable="true"]', timeoutMs: 12000 },
};
