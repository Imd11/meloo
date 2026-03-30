import type { PlatformConfig } from '@/shared/types';

export const redditConfig: PlatformConfig = {
  id: 'reddit',
  name: 'Reddit',
  icon: 'reddit.png',
  publishUrl: 'https://www.reddit.com/submit',
  cookieDomain: '.reddit.com',
  contentTypes: ['post'],
  selectors: {
    titleInput: 'textarea[placeholder*="Title"], input[placeholder*="Title"], textarea[aria-label*="Title"], input[aria-label*="Title"], faceplate-textarea-input[placeholder*="Title"], faceplate-textarea-input[aria-label*="Title"], shreddit-title, shreddit-title textarea, shreddit-title input',
    contentArea: 'textarea[placeholder*="Body text"], textarea[aria-label*="Body text"], faceplate-textarea-input[placeholder*="Body text"], faceplate-textarea-input[aria-label*="Body text"], faceplate-textarea-input[name="body"], div[slot="rte"] div[contenteditable="true"], div[slot="rte"] textarea',
    submitButton: 'button[type="submit"][slot="submit-button"]',
    loginIndicator: 'faceplate-tracker[source="nav"][action="click"][noun="profile"]',
  },
  limits: { textLength: 40000 },
  steps: ['fillTitle', 'fillContent', 'submit'],
  waitCondition: { selector: 'textarea[placeholder*="Title"], faceplate-textarea-input[placeholder*="Title"], div[slot="rte"], textarea[placeholder*="Body text"]', timeoutMs: 10000 },
  targetSelection: {
    required: true,
    placeholder: '请选择 subreddit',
    fetchKey: 'reddit',
  },
};
