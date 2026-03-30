import type { PlatformConfig } from '@/shared/types';

// Unified platform registry
export { weiboConfig } from './weibo';
export { weiboArticleConfig } from './weibo-article';
export { twitterConfig } from './twitter';
export { xiaohongshuConfig } from './xiaohongshu';
export { doubanConfig } from './douban';
export { linkedinConfig } from './linkedin';
export { okjikeConfig } from './okjike';
export { zsxqPostConfig } from './zsxq-post';
export { zsxqArticleConfig } from './zsxq-article';
export { toutiaoConfig } from './toutiao';
export { toutiaoArticleConfig } from './toutiao-article';
export { juejinPostConfig } from './juejin-post';
export { juejinArticleConfig } from './juejin-article';
export { xiaoheiheConfig } from './xiaoheihe';
export { facebookConfig } from './facebook';
export { threadsConfig } from './threads';
export { blueskyConfig } from './bluesky';
export { redditConfig } from './reddit';
export { instagramConfig } from './instagram';
export { wechatPostConfig } from './wechat-post';
export { wechatConfig } from './wechat';
export { bilibiliPostConfig } from './bilibili-post';
export { bilibiliConfig } from './bilibili';
export { zhihuConfig } from './zhihu';
export { baijiahaoPostConfig } from './baijiahao-post';
export { baijiahaoArticleConfig } from './baijiahao-article';
export { substackNoteConfig } from './substack-note';
export { substackArticleConfig } from './substack-article';
export { mediumConfig } from './medium';
export { naverBlogConfig } from './naver-blog';
export { brunchStoryConfig } from './brunch-story';
export { noteConfig } from './note';
export { jianshuConfig } from './jianshu';
export { csdnConfig } from './csdn';
export { penguinConfig } from './penguin';
export { sohuConfig } from './sohu';
export { sspaiConfig } from './sspai';
export { wordpressConfig } from './wordpress';

// Imports for the aggregate array
import { weiboConfig } from './weibo';
import { weiboArticleConfig } from './weibo-article';
import { twitterConfig } from './twitter';
import { xiaohongshuConfig } from './xiaohongshu';
import { doubanConfig } from './douban';
import { linkedinConfig } from './linkedin';
import { okjikeConfig } from './okjike';
import { zsxqPostConfig } from './zsxq-post';
import { zsxqArticleConfig } from './zsxq-article';
import { toutiaoConfig } from './toutiao';
import { toutiaoArticleConfig } from './toutiao-article';
import { juejinPostConfig } from './juejin-post';
import { juejinArticleConfig } from './juejin-article';
import { xiaoheiheConfig } from './xiaoheihe';
import { facebookConfig } from './facebook';
import { threadsConfig } from './threads';
import { blueskyConfig } from './bluesky';
import { redditConfig } from './reddit';
import { instagramConfig } from './instagram';
import { wechatPostConfig } from './wechat-post';
import { wechatConfig } from './wechat';
import { bilibiliPostConfig } from './bilibili-post';
import { bilibiliConfig } from './bilibili';
import { zhihuConfig } from './zhihu';
import { baijiahaoPostConfig } from './baijiahao-post';
import { baijiahaoArticleConfig } from './baijiahao-article';
import { substackNoteConfig } from './substack-note';
import { substackArticleConfig } from './substack-article';
import { mediumConfig } from './medium';
import { naverBlogConfig } from './naver-blog';
import { brunchStoryConfig } from './brunch-story';
import { noteConfig } from './note';
import { jianshuConfig } from './jianshu';
import { csdnConfig } from './csdn';
import { penguinConfig } from './penguin';
import { sohuConfig } from './sohu';
import { sspaiConfig } from './sspai';
import { wordpressConfig } from './wordpress';

/** All platform configurations */
export const allPlatformConfigs: PlatformConfig[] = [
  weiboConfig,
  weiboArticleConfig,
  twitterConfig,
  xiaohongshuConfig,
  doubanConfig,
  linkedinConfig,
  okjikeConfig,
  zsxqPostConfig,
  zsxqArticleConfig,
  toutiaoConfig,
  toutiaoArticleConfig,
  juejinPostConfig,
  juejinArticleConfig,
  xiaoheiheConfig,
  facebookConfig,
  threadsConfig,
  blueskyConfig,
  redditConfig,
  instagramConfig,
  wechatPostConfig,
  wechatConfig,
  bilibiliPostConfig,
  bilibiliConfig,
  zhihuConfig,
  baijiahaoPostConfig,
  baijiahaoArticleConfig,
  substackNoteConfig,
  substackArticleConfig,
  mediumConfig,
  naverBlogConfig,
  brunchStoryConfig,
  noteConfig,
  jianshuConfig,
  csdnConfig,
  penguinConfig,
  sohuConfig,
  sspaiConfig,
  wordpressConfig,
];
