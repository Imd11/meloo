import type { PlatformAdaptationProfile } from '@/shared/adaptationTypes';

export const weiboProfile: PlatformAdaptationProfile = {
  archetypeId: 'feed-post',
  formatTier: 'plain',
  title: {
    required: false,
    maxLength: 30,
    style: 'punchy',
  },
  opening: {
    mode: 'hook',
    length: 'short',
  },
  body: {
    compressionRatio: 0.25,      // 强压缩到 2000 字以内的 1/4
    paragraphLength: 'short',
    headingDensity: 'none',
    preserveList: false,
    preserveQuote: false,
    preserveCodeBlock: false,
  },
  tone: {
    formality: 25,
    warmth: 75,
    authority: 35,
    directness: 85,
  },
  tags: {
    enabled: true,
    count: 2,
    placement: 'end',
    style: 'conversational',
  },
  cta: {
    strength: 'soft',
    placement: 'end',
  },
  fields: {
    needsSummary: false,
    needsCover: false,
    needsDescription: false,
  },
};
