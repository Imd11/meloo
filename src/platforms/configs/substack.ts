import type { PlatformConfig } from '@/shared/types';

export const substackConfig: PlatformConfig = {
  id: 'substack',
  name: 'Substack',
  icon: 'substack.png',
  publishUrl: 'https://substack.com/publish/post',
  cookieDomain: '.substack.com',
  contentTypes: ['article'],
  selectors: {
    titleInput: 'div[class*="post-title"] textarea',
    contentArea: 'div[class*="ProseMirror"][contenteditable="true"]',
    submitButton: 'button[class*="publish-btn"]',
    imageUpload: 'input[type="file"][accept*="image"]',
    loginIndicator: 'div[class*="user-indicator"]',
  },
  limits: { textLength: 100000 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[class*="ProseMirror"]', timeoutMs: 10000 },
};
