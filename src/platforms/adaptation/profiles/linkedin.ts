import type { PlatformAdaptationProfile } from '@/shared/adaptationTypes';

export const linkedinProfile: PlatformAdaptationProfile = {
  archetypeId: 'professional-post',
  formatTier: 'structured',
  title: {
    required: false,
    maxLength: 150,
    style: 'professional',
  },
  opening: {
    mode: 'summary',
    length: 'short',
  },
  body: {
    compressionRatio: 0.5,
    paragraphLength: 'medium',
    headingDensity: 'sparse',
    preserveList: true,
    preserveQuote: true,
    preserveCodeBlock: false,
  },
  tone: {
    formality: 80,
    warmth: 40,
    authority: 75,
    directness: 55,
  },
  tags: {
    enabled: true,
    count: 3,
    placement: 'end',
    style: 'keyword',
  },
  cta: {
    strength: 'medium',
    placement: 'end',
  },
  fields: {
    needsSummary: false,
    needsCover: false,
    needsDescription: false,
  },
};
