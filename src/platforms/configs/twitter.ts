import type { PlatformConfig } from '@/shared/types';

export const twitterConfig: PlatformConfig = {
  id: 'twitter',
  name: 'X (Twitter)',
  icon: 'twitter.png',
  publishUrl: 'https://x.com/compose/post',
  cookieDomain: '.x.com',
  contentTypes: ['post'],
  selectors: {
    contentArea: 'div[data-testid="tweetTextarea_0"][role="textbox"]',
    submitButton: 'button[data-testid="tweetButton"]',
    imageUpload: 'input[data-testid="fileInput"][type="file"]',
    loginIndicator: 'a[data-testid="AppTabBar_Profile_Link"]',
  },
  limits: { textLength: 280, imageCount: 4 },
  steps: ['fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'div[data-testid="tweetTextarea_0"]', timeoutMs: 10000 },
};
