import type { PlatformAdaptationProfile } from '@/shared/adaptationTypes';

export interface ArchetypeDefinition {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly defaultProfile: Omit<PlatformAdaptationProfile, 'archetypeId'>;
}

export const ARCHETYPES: readonly ArchetypeDefinition[] = [
  {
    id: 'longform-column',
    label: '长文专栏',
    description: '适合公众号、笔记平台等需要深度阅读的内容',
    defaultProfile: {
      formatTier: 'rich',
      title: { required: true, style: 'informative' },
      opening: { mode: 'thesis', length: 'medium' },
      body: {
        compressionRatio: 1.0,
        paragraphLength: 'long',
        headingDensity: 'normal',
        preserveList: true,
        preserveQuote: true,
        preserveCodeBlock: true,
      },
      tone: { formality: 70, warmth: 60, authority: 50, directness: 40 },
      tags: { enabled: true, count: 5, placement: 'end', style: 'topic' },
      cta: { strength: 'medium', placement: 'end' },
      fields: { needsSummary: true, needsCover: true, needsDescription: true },
    },
  },
  {
    id: 'feed-post',
    label: '信息流帖子',
    description: '适合微博、微头条等短平快的信息流内容',
    defaultProfile: {
      formatTier: 'plain',
      title: { required: false, style: 'punchy' },
      opening: { mode: 'hook', length: 'short' },
      body: {
        compressionRatio: 0.3,
        paragraphLength: 'short',
        headingDensity: 'none',
        preserveList: false,
        preserveQuote: false,
        preserveCodeBlock: false,
      },
      tone: { formality: 30, warmth: 70, authority: 40, directness: 80 },
      tags: { enabled: true, count: 3, placement: 'end', style: 'conversational' },
      cta: { strength: 'soft', placement: 'end' },
      fields: { needsSummary: false, needsCover: false, needsDescription: false },
    },
  },
  {
    id: 'professional-post',
    label: '职业动态',
    description: '适合 LinkedIn 等职业社交平台',
    defaultProfile: {
      formatTier: 'structured',
      title: { required: false, style: 'professional' },
      opening: { mode: 'summary', length: 'short' },
      body: {
        compressionRatio: 0.6,
        paragraphLength: 'medium',
        headingDensity: 'sparse',
        preserveList: true,
        preserveQuote: true,
        preserveCodeBlock: false,
      },
      tone: { formality: 80, warmth: 40, authority: 70, directness: 60 },
      tags: { enabled: true, count: 3, placement: 'end', style: 'keyword' },
      cta: { strength: 'medium', placement: 'end' },
      fields: { needsSummary: false, needsCover: false, needsDescription: false },
    },
  },
  {
    id: 'community-post',
    label: '社区帖子',
    description: '适合 Reddit 等社区论坛',
    defaultProfile: {
      formatTier: 'plain',
      title: { required: true, style: 'punchy' },
      opening: { mode: 'hook', length: 'short' },
      body: {
        compressionRatio: 0.8,
        paragraphLength: 'medium',
        headingDensity: 'sparse',
        preserveList: true,
        preserveQuote: true,
        preserveCodeBlock: true,
      },
      tone: { formality: 20, warmth: 80, authority: 30, directness: 70 },
      tags: { enabled: true, count: 5, placement: 'end', style: 'topic' },
      cta: { strength: 'none', placement: 'none' },
      fields: { needsSummary: false, needsCover: false, needsDescription: false },
    },
  },
  {
    id: 'newsletter-article',
    label: 'Newsletter 文章',
    description: '适合 Substack 等 newsletter 平台',
    defaultProfile: {
      formatTier: 'rich',
      title: { required: true, style: 'informative' },
      opening: { mode: 'hook', length: 'medium' },
      body: {
        compressionRatio: 0.95,
        paragraphLength: 'long',
        headingDensity: 'normal',
        preserveList: true,
        preserveQuote: true,
        preserveCodeBlock: true,
      },
      tone: { formality: 60, warmth: 80, authority: 50, directness: 30 },
      tags: { enabled: true, count: 3, placement: 'end', style: 'keyword' },
      cta: { strength: 'strong', placement: 'inline' },
      fields: { needsSummary: true, needsCover: true, needsDescription: false },
    },
  },
];

/** 根据 archetypeId 获取完整的默认 profile */
export const getArchetypeDefaultProfile = (
  archetypeId: string,
): Omit<PlatformAdaptationProfile, 'archetypeId'> | null => {
  const archetype = ARCHETYPES.find((a) => a.id === archetypeId);
  return archetype?.defaultProfile ?? null;
};

/** 根据 archetypeId 获取 ArchetypeDefinition */
export const getArchetype = (archetypeId: string): ArchetypeDefinition | null => {
  return ARCHETYPES.find((a) => a.id === archetypeId) ?? null;
};
