import type { PlatformConfig } from '@/shared/types';

export const redditConfig: PlatformConfig = {
  id: 'reddit',
  name: 'Reddit',
  icon: 'reddit.png',
  publishUrl: 'https://www.reddit.com/submit',
  cookieDomain: '.reddit.com',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div[slot="rte"] div[contenteditable="true"]',
    submitButton: 'button[type="submit"][slot="submit-button"]',
    loginIndicator: 'faceplate-tracker[source="nav"][action="click"][noun="profile"]',
  },
  limits: { textLength: 40000 },
  steps: ['fillContent', 'submit'],
  waitCondition: { selector: 'div[slot="rte"]', timeoutMs: 10000 },
  targetSelection: {
    required: true,
    placeholder: '请选择 subreddit',
    fetchKey: 'reddit',
  },
};
