import type { PlatformConfig } from '@/shared/types';

// Post platforms
export { weiboConfig } from './weibo';
export { twitterConfig } from './twitter';
export { xiaohongshuConfig } from './xiaohongshu';
export { doubanConfig } from './douban';
export { xueqiuConfig } from './xueqiu';
export { maimaiConfig } from './maimai';
export { linkedinConfig } from './linkedin';
export { okjikeConfig } from './okjike';
export { zsxqConfig } from './zsxq';
export { toutiaoConfig } from './toutiao';
export { juejinPostConfig } from './juejin-post';
export { xiaoheiheConfig } from './xiaoheihe';
export { facebookConfig } from './facebook';
export { threadsConfig } from './threads';
export { blueskyConfig } from './bluesky';
export { redditConfig } from './reddit';
export { instagramConfig } from './instagram';

// Article platforms
export { wechatConfig } from './wechat';
export { zhihuConfig } from './zhihu';
export { baijiahaoConfig } from './baijiahao';
export { bilibiliConfig } from './bilibili';
export { dedaoConfig } from './dedao';
export { substackConfig } from './substack';
export { juejinArticleConfig } from './juejin-article';

// Imports for the aggregate array
import { weiboConfig } from './weibo';
import { twitterConfig } from './twitter';
import { xiaohongshuConfig } from './xiaohongshu';
import { doubanConfig } from './douban';
import { xueqiuConfig } from './xueqiu';
import { maimaiConfig } from './maimai';
import { linkedinConfig } from './linkedin';
import { okjikeConfig } from './okjike';
import { zsxqConfig } from './zsxq';
import { toutiaoConfig } from './toutiao';
import { juejinPostConfig } from './juejin-post';
import { xiaoheiheConfig } from './xiaoheihe';
import { facebookConfig } from './facebook';
import { threadsConfig } from './threads';
import { blueskyConfig } from './bluesky';
import { redditConfig } from './reddit';
import { instagramConfig } from './instagram';
import { wechatConfig } from './wechat';
import { zhihuConfig } from './zhihu';
import { baijiahaoConfig } from './baijiahao';
import { bilibiliConfig } from './bilibili';
import { dedaoConfig } from './dedao';
import { substackConfig } from './substack';
import { juejinArticleConfig } from './juejin-article';

/** All 24 platform configurations */
export const allPlatformConfigs: PlatformConfig[] = [
  // Post platforms
  weiboConfig,
  twitterConfig,
  xiaohongshuConfig,
  doubanConfig,
  xueqiuConfig,
  maimaiConfig,
  linkedinConfig,
  okjikeConfig,
  zsxqConfig,
  toutiaoConfig,
  juejinPostConfig,
  xiaoheiheConfig,
  facebookConfig,
  threadsConfig,
  blueskyConfig,
  redditConfig,
  instagramConfig,
  // Article platforms
  wechatConfig,
  zhihuConfig,
  baijiahaoConfig,
  bilibiliConfig,
  dedaoConfig,
  substackConfig,
  juejinArticleConfig,
];
