import type { PlatformAdaptationProfile } from '@/shared/adaptationTypes';
import { getArchetypeDefaultProfile } from '../archetypes';

import { weiboProfile } from './weibo';
import { linkedinProfile } from './linkedin';
import { wechatPostProfile } from './wechat-post';
import { redditProfile } from './reddit';
import { substackArticleProfile } from './substack-article';

/** Platform ID -> Profile 映射表 */
const PLATFORM_PROFILE_MAP: Record<string, PlatformAdaptationProfile> = {
  'weibo': weiboProfile,
  'toutiao': weiboProfile,         // 同样是 feed-post，原型相同
  'wechat-post': wechatPostProfile,
  'wechat': wechatPostProfile,     // 公众号
  'linkedin': linkedinProfile,
  'reddit': redditProfile,
  'substack-article': substackArticleProfile,
  'juejin-article': wechatPostProfile,  // 掘金文章类似长文专栏
  'juejin-post': weiboProfile,          // 掘金沸点类似信息流
  'twitter': weiboProfile,              // 推特类似微博
  'threads': weiboProfile,              // Threads 类似微博
};

/** 获取指定平台的适配配置 */
export const getPlatformProfile = (
  platformId: string,
): PlatformAdaptationProfile | null => {
  // 先查映射表
  if (PLATFORM_PROFILE_MAP[platformId]) {
    return PLATFORM_PROFILE_MAP[platformId];
  }

  // 按命名约定推断 archetype
  if (platformId.includes('wechat') || platformId.includes('juejin-article') || platformId.includes('note')) {
    return {
      ...getArchetypeDefaultProfile('longform-column')!,
      archetypeId: 'longform-column',
    };
  }

  if (platformId.includes('toutiao') || platformId.includes('weibo') || platformId.includes('twitter') || platformId.includes('threads')) {
    return {
      ...getArchetypeDefaultProfile('feed-post')!,
      archetypeId: 'feed-post',
    };
  }

  if (platformId.includes('linkedin')) {
    return {
      ...getArchetypeDefaultProfile('professional-post')!,
      archetypeId: 'professional-post',
    };
  }

  if (platformId.includes('reddit') || platformId.includes('community')) {
    return {
      ...getArchetypeDefaultProfile('community-post')!,
      archetypeId: 'community-post',
    };
  }

  if (platformId.includes('substack')) {
    return {
      ...getArchetypeDefaultProfile('newsletter-article')!,
      archetypeId: 'newsletter-article',
    };
  }

  // 默认返回 feed-post 原型
  return {
    ...getArchetypeDefaultProfile('feed-post')!,
    archetypeId: 'feed-post',
  };
};

/** 重新导出所有 profile 供其他模块使用 */
export {
  weiboProfile,
  linkedinProfile,
  wechatPostProfile,
  redditProfile,
  substackArticleProfile,
};
