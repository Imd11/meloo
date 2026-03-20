import type { PlatformConfig } from '@/shared/types';

export const twitterConfig: PlatformConfig = {
  id: 'twitter',
  name: 'X (Twitter)',
  icon: 'twitter.png',
  publishUrl: 'https://x.com/compose/post',
  cookieDomain: '.x.com',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div[data-testid="tweetTextarea_0"][role="textbox"], div[role="textbox"][data-testid^="tweetTextarea_"]',
    submitButton: 'button[data-testid="tweetButton"], button[data-testid="tweetButtonInline"]',
    imageUpload: 'input[data-testid="fileInput"][type="file"]',
    loginIndicator: 'a[data-testid="AppTabBar_Profile_Link"]',
  },
  limits: { textLength: 280, imageCount: 4 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  execution: {
    mode: 'dom',
    preserveReusableTab: true,
  },
  successProbe: 'twitterCreatePost',
  successTimeoutMs: 8_000,
  tabReuseUrlPatterns: ['*://x.com/*', '*://twitter.com/*'],
  waitCondition: { selector: 'div[data-testid="tweetTextarea_0"], div[role="textbox"][data-testid^="tweetTextarea_"]', timeoutMs: 10000 },
};
