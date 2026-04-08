import type { PlatformAdaptationProfile } from '@/shared/adaptationTypes';

export const substackArticleProfile: PlatformAdaptationProfile = {
  archetypeId: 'newsletter-article',
  formatTier: 'rich',
  title: {
    required: true,
    maxLength: 100,
    style: 'informative',
  },
  opening: {
    mode: 'hook',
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
    formality: 60,
    warmth: 80,
    authority: 50,
    directness: 30,
  },
  tags: {
    enabled: true,
    count: 3,
    placement: 'end',
    style: 'keyword',
  },
  cta: {
    strength: 'strong',
    placement: 'inline',
  },
  fields: {
    needsSummary: true,
    needsCover: true,
    needsDescription: false,
  },
};
