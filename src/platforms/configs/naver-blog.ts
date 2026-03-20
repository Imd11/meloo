import type { PlatformConfig } from '@/shared/types';

export const naverBlogConfig: PlatformConfig = {
  id: 'naver-blog',
  name: 'Naver Blog',
  icon: 'medium.png',
  publishUrl: 'https://section.blog.naver.com/BlogHome.naver',
  cookieDomain: '.naver.com',
  contentTypes: ['article'],
  publishUrlResolver: {
    urlPattern: 'blog\\.naver\\.com\\/([^/?#]+)',
    urlTemplate: 'https://blog.naver.com/PostWriteForm.naver?blogId={value}&Redirect=Write',
  },
  selectors: {
    titleInput: 'input[placeholder*="제목"], textarea[placeholder*="제목"], input, textarea',
    contentArea: 'div[contenteditable="true"], iframe, textarea',
    submitButton: 'button, [role="button"]',
    imageUpload: 'input[type="file"][accept*="image"], input[type="file"]',
    loginIndicator: 'img, [class*="profile"], [class*="avatar"]',
  },
  limits: { textLength: 100000, imageCount: 20 },
  steps: ['fillTitle', 'fillContent', 'uploadImages', 'submit'],
  waitCondition: { selector: 'input, textarea, div[contenteditable="true"]', timeoutMs: 12000 },
};
