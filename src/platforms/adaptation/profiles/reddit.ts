import type { PlatformAdaptationProfile } from '@/shared/adaptationTypes';

export const redditProfile: PlatformAdaptationProfile = {
  archetypeId: 'community-post',
  formatTier: 'plain',
  title: {
    required: true,
    maxLength: 300,
    style: 'punchy',
  },
  opening: {
    mode: 'hook',
    length: 'short',
  },
  body: {
    compressionRatio: 0.8,
    paragraphLength: 'medium',
    headingDensity: 'sparse',
    preserveList: true,
    preserveQuote: true,
    preserveCodeBlock: true,
  },
  tone: {
    formality: 20,
    warmth: 80,
    authority: 30,
    directness: 70,
  },
  tags: {
    enabled: true,
    count: 5,
    placement: 'end',
    style: 'topic',
  },
  cta: {
    strength: 'none',
    placement: 'none',
  },
  fields: {
    needsSummary: false,
    needsCover: false,
    needsDescription: false,
  },
};
