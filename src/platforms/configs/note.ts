import type { PlatformConfig } from '@/shared/types';

export const noteConfig: PlatformConfig = {
  id: 'note',
  name: 'note',
  icon: 'note.png',
  publishUrl: 'https://note.com/notes/new',
  cookieDomain: '.note.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'textarea[placeholder*="タイトル"], input[placeholder*="タイトル"]',
    contentArea: 'div[contenteditable="true"], textarea[placeholder*="本文"]',
    submitButton: 'button',
    loginIndicator: 'img[alt*="avatar"], img[class*="avatar"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'div[contenteditable="true"], textarea[placeholder*="本文"]', timeoutMs: 10000 },
};
