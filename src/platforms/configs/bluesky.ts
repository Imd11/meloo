import type { PlatformConfig } from '@/shared/types';

export const blueskyConfig: PlatformConfig = {
  id: 'bluesky',
  name: 'Bluesky',
  icon: 'bluesky.png',
  publishUrl: 'https://bsky.app/',
  cookieDomain: '.bsky.app',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div[role="dialog"] div[contenteditable="true"], div[role="dialog"] [role="textbox"], div[role="textbox"][contenteditable="true"], div[class*="ComposePost"] div[contenteditable="true"], textarea[data-testid="composerTextArea"]',
    submitButton: 'button[data-testid="composerPublishBtn"]',
    imageUpload: 'input[type="file"][accept*="image"], input[type="file"]',
    loginIndicator: 'div[data-testid="profileHeaderAvatar"]',
  },
  limits: { textLength: 300, imageCount: 4 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[class*="ComposePost"]', timeoutMs: 10000 },
};
