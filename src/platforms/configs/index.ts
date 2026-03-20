import type { PlatformConfig } from '@/shared/types';

// Post platforms
export { weiboConfig } from './weibo';
export { twitterConfig } from './twitter';
export { xiaohongshuConfig } from './xiaohongshu';
export { doubanConfig } from './douban';
export { xueqiuConfig } from './xueqiu';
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
export { channelsConfig } from './channels';
export { wechatPostConfig } from './wechat-post';
export { zhihuThoughtConfig } from './zhihu-thought';
export { douyinConfig } from './douyin';
export { kuaishouConfig } from './kuaishou';
export { bilibiliPostConfig } from './bilibili-post';

// Article platforms
export { wechatConfig } from './wechat';
export { zhihuConfig } from './zhihu';
export { baijiahaoConfig } from './baijiahao';
export { bilibiliConfig } from './bilibili';
export { dedaoConfig } from './dedao';
export { substackConfig } from './substack';
export { juejinArticleConfig } from './juejin-article';
export { mediumConfig } from './medium';
export { naverBlogConfig } from './naver-blog';
export { brunchStoryConfig } from './brunch-story';
export { noteConfig } from './note';
export { jianshuConfig } from './jianshu';
export { csdnConfig } from './csdn';
export { toutiaoArticleConfig } from './toutiao-article';
export { penguinConfig } from './penguin';
export { neteaseConfig } from './netease';
export { sohuConfig } from './sohu';
export { weiboArticleConfig } from './weibo-article';
export { tonghuashunConfig } from './tonghuashun';
export { caifuhaoConfig } from './caifuhao';
export { cto51Config } from './cto51';
export { infoqConfig } from './infoq';
export { segmentfaultConfig } from './segmentfault';
export { oschinaConfig } from './oschina';
export { aliyunConfig } from './aliyun';
export { sspaiConfig } from './sspai';
export { woshipmConfig } from './woshipm';
export { smzdmConfig } from './smzdm';
export { wordpressConfig } from './wordpress';
export { meipianConfig } from './meipian';
export { yidianzixunConfig } from './yidianzixun';
export { dayuhaoConfig } from './dayuhao';
export { kuaichuanhaoConfig } from './kuaichuanhao';
export { dingdianhaoConfig } from './dingdianhao';
export { chejiahaoConfig } from './chejia';

// Imports for the aggregate array
import { weiboConfig } from './weibo';
import { twitterConfig } from './twitter';
import { xiaohongshuConfig } from './xiaohongshu';
import { doubanConfig } from './douban';
import { xueqiuConfig } from './xueqiu';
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
import { channelsConfig } from './channels';
import { wechatPostConfig } from './wechat-post';
import { zhihuThoughtConfig } from './zhihu-thought';
import { douyinConfig } from './douyin';
import { kuaishouConfig } from './kuaishou';
import { bilibiliPostConfig } from './bilibili-post';
import { wechatConfig } from './wechat';
import { zhihuConfig } from './zhihu';
import { baijiahaoConfig } from './baijiahao';
import { bilibiliConfig } from './bilibili';
import { dedaoConfig } from './dedao';
import { substackConfig } from './substack';
import { juejinArticleConfig } from './juejin-article';
import { mediumConfig } from './medium';
import { naverBlogConfig } from './naver-blog';
import { brunchStoryConfig } from './brunch-story';
import { noteConfig } from './note';
import { jianshuConfig } from './jianshu';
import { csdnConfig } from './csdn';
import { toutiaoArticleConfig } from './toutiao-article';
import { penguinConfig } from './penguin';
import { neteaseConfig } from './netease';
import { sohuConfig } from './sohu';
import { weiboArticleConfig } from './weibo-article';
import { tonghuashunConfig } from './tonghuashun';
import { caifuhaoConfig } from './caifuhao';
import { cto51Config } from './cto51';
import { infoqConfig } from './infoq';
import { segmentfaultConfig } from './segmentfault';
import { oschinaConfig } from './oschina';
import { aliyunConfig } from './aliyun';
import { sspaiConfig } from './sspai';
import { woshipmConfig } from './woshipm';
import { smzdmConfig } from './smzdm';
import { wordpressConfig } from './wordpress';
import { meipianConfig } from './meipian';
import { yidianzixunConfig } from './yidianzixun';
import { dayuhaoConfig } from './dayuhao';
import { kuaichuanhaoConfig } from './kuaichuanhao';
import { dingdianhaoConfig } from './dingdianhao';
import { chejiahaoConfig } from './chejia';

/** All 57 platform configurations */
export const allPlatformConfigs: PlatformConfig[] = [
  // Post platforms
  weiboConfig,
  twitterConfig,
  xiaohongshuConfig,
  doubanConfig,
  xueqiuConfig,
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
  channelsConfig,
  wechatPostConfig,
  zhihuThoughtConfig,
  douyinConfig,
  kuaishouConfig,
  bilibiliPostConfig,
  // Article platforms
  wechatConfig,
  zhihuConfig,
  baijiahaoConfig,
  bilibiliConfig,
  dedaoConfig,
  substackConfig,
  juejinArticleConfig,
  mediumConfig,
  naverBlogConfig,
  brunchStoryConfig,
  noteConfig,
  jianshuConfig,
  csdnConfig,
  toutiaoArticleConfig,
  penguinConfig,
  neteaseConfig,
  sohuConfig,
  weiboArticleConfig,
  tonghuashunConfig,
  caifuhaoConfig,
  cto51Config,
  infoqConfig,
  segmentfaultConfig,
  oschinaConfig,
  aliyunConfig,
  sspaiConfig,
  woshipmConfig,
  smzdmConfig,
  wordpressConfig,
  meipianConfig,
  yidianzixunConfig,
  dayuhaoConfig,
  kuaichuanhaoConfig,
  dingdianhaoConfig,
  chejiahaoConfig,
];
