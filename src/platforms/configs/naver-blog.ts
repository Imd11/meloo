import type { PlatformConfig } from '@/shared/types';

export const naverBlogConfig: PlatformConfig = {
  id: 'naver-blog',
  name: 'Naver Blog',
  icon: 'naver-blog.svg',
  publishUrl: 'https://blog.naver.com/',
  cookieDomain: '.naver.com',
  contentTypes: ['article'],
  tabReuseUrlPatterns: ['*://blog.naver.com/*', '*://*.blog.me/*', '*://section.blog.naver.com/*'],
  publishUrlResolver: {
    urlPattern:
      '((?:(?<=blog\\.naver\\.com\\/)(?!PostWriteForm\\.naver|PostList\\.naver|BlogHome\\.naver)[^/?#&]+|(?<=[?&]blogId=)[^&#]+))',
    urlTemplate: 'https://blog.naver.com/{value}/postwrite',
  },
  selectors: {
    titleInput:
      'p.se-text-paragraph:has(span.__se_placeholder.se-fs32), p.se-text-paragraph span.__se_placeholder.se-fs32, span.__se_placeholder.se-fs32',
    contentArea:
      'p.se-text-paragraph:has(span.__se_placeholder.se-fs15), p.se-text-paragraph span.__se_placeholder.se-fs15, span.__se_placeholder.se-fs15',
    submitButton: 'button, [role="button"]',
    imageUpload: 'input[type="file"][accept*="image"], input[type="file"]',
    loginIndicator: 'img, [class*="profile"], [class*="avatar"]',
  },
  limits: { textLength: 100000, imageCount: 20 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'iframe[id^="mainFrame"], p.se-text-paragraph, span.__se_placeholder', timeoutMs: 12000 },
};
