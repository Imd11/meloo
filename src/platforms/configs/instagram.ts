import type { PlatformConfig } from '@/shared/types';

export const instagramConfig: PlatformConfig = {
  id: 'instagram',
  name: 'Instagram',
  icon: 'instagram.png',
  publishUrl: 'https://www.instagram.com/',
  cookieDomain: '.instagram.com',
  contentTypes: ['post'],
  tabReuseUrlPatterns: ['*://www.instagram.com/*', '*://instagram.com/*'],
  selectors: {
    preClickTrigger: 'a[role="link"] svg[aria-label="新帖子"], a[role="link"] svg[aria-label="New post"], a[role="link"] svg[aria-label="Create"], a[href="/create/select/"], a[href*="/create/"], div[role="button"][tabindex="0"]',
    contentArea: 'textarea[aria-label="Write a caption..."], textarea[aria-label*="caption"], div[role="textbox"][contenteditable="true"]',
    submitButton: 'button[class*="share"], button[type="button"]:last-child',
    imageUpload: 'input[type="file"][accept*="image"][multiple], input[type="file"][accept*="image"], input[type="file"]',
    loginIndicator: 'a[href*="/direct/inbox"]',
  },
  limits: { textLength: 2200, imageCount: 10 },
  steps: ['uploadImages', 'fillContent', 'submit'],
  execution: {
    mode: 'dom',
    preserveReusableTab: true,
  },
  waitCondition: { selector: 'input[type="file"][accept*="image"]', timeoutMs: 10000 },
};
