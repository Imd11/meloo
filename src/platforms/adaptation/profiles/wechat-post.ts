import type { PlatformAdaptationProfile } from '@/shared/adaptationTypes';

export const wechatPostProfile: PlatformAdaptationProfile = {
  archetypeId: 'longform-column',
  formatTier: 'rich',
  title: {
    required: true,
    maxLength: 64,
    style: 'informative',
  },
  opening: {
    mode: 'thesis',
    length: 'medium',
  },
  body: {
    compressionRatio: 0.95,
    paragraphLength: 'long',
    headingDensity: 'normal',
    preserveList: true,
    preserveQuote: true,
    preserveCodeBlock: true,
  },
  tone: {
    formality: 65,
    warmth: 65,
    authority: 50,
    directness: 35,
  },
  tags: {
    enabled: true,
    count: 3,
    placement: 'end',
    style: 'topic',
  },
  cta: {
    strength: 'medium',
    placement: 'end',
  },
  fields: {
    needsSummary: true,
    needsCover: true,
    needsDescription: true,
  },
};
