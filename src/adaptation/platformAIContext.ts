import { allPlatformConfigs } from '@/platforms/configs';
import type { PlatformConfig } from '@/shared/types';

export type PlatformAIArchetype =
  | 'micro-feed'
  | 'cn-feed'
  | 'social-feed'
  | 'visual-caption'
  | 'professional-post'
  | 'community-post'
  | 'community-note'
  | 'casual-feed'
  | 'community-feed'
  | 'visual-lifestyle-article'
  | 'longform-column'
  | 'rich-social-post'
  | 'news-feed-article'
  | 'knowledge-article'
  | 'developer-article'
  | 'developer-feed'
  | 'youth-column'
  | 'youth-feed'
  | 'private-community-article'
  | 'private-community-post'
  | 'newsletter-article'
  | 'newsletter-note'
  | 'essay-article'
  | 'web-article'
  | 'jp-essay-column'
  | 'kr-blog-article'
  | 'kr-essay-column'
  | 'media-column'
  | 'premium-tech-essay'
  | 'cn-longform-social';

export interface PlatformAIContext {
  readonly platformId: string;
  readonly platformName: string;
  readonly archetype: PlatformAIArchetype;
  readonly audienceExpectation: string;
  readonly capability: {
    readonly formatTier: 'rich' | 'structured' | 'plain';
    readonly preserveHeadings: boolean;
    readonly preserveLists: boolean;
    readonly preserveQuotes: boolean;
    readonly preserveCodeBlocks: boolean;
  };
  readonly adaptation: {
    readonly titleRequired: boolean;
    readonly titleMaxLength?: number;
    readonly openingMode: 'hook' | 'summary' | 'thesis' | 'none';
    readonly targetLength: 'very-short' | 'short' | 'medium' | 'long' | 'full';
    readonly compressionRatio: number;
    readonly paragraphLength: 'short' | 'medium' | 'long';
    readonly tone: {
      readonly formality: number;
      readonly warmth: number;
      readonly authority: number;
      readonly directness: number;
    };
    readonly tags: {
      readonly enabled: boolean;
      readonly count: number;
      readonly style: 'none' | 'natural' | 'hashtag' | 'keyword' | 'topic';
    };
    readonly cta: {
      readonly strength: 'none' | 'soft' | 'medium' | 'strong';
      readonly placement: 'none' | 'end' | 'inline';
    };
  };
  readonly structure: {
    readonly needsSummary: boolean;
    readonly needsCover: boolean;
    readonly needsDescription: boolean;
    readonly bodyFieldName: 'body' | 'caption' | 'post' | 'article';
    readonly imageRequired: boolean;
    readonly supportsMultipleImages: boolean;
    readonly maxImages?: number;
  };
  readonly avoid: readonly string[];
}

type ContextOverride = {
  readonly archetype: PlatformAIArchetype;
  readonly audienceExpectation: string;
  readonly capability: PlatformAIContext['capability'];
  readonly adaptation: Partial<Omit<PlatformAIContext['adaptation'], 'tone' | 'tags' | 'cta'>> & {
    readonly tone?: Partial<PlatformAIContext['adaptation']['tone']>;
    readonly tags?: Partial<PlatformAIContext['adaptation']['tags']>;
    readonly cta?: Partial<PlatformAIContext['adaptation']['cta']>;
  };
  readonly structure?: Partial<PlatformAIContext['structure']>;
  readonly avoid: readonly string[];
};

const plainCapability: PlatformAIContext['capability'] = {
  formatTier: 'plain',
  preserveHeadings: false,
  preserveLists: false,
  preserveQuotes: false,
  preserveCodeBlocks: false,
};

const structuredCapability: PlatformAIContext['capability'] = {
  formatTier: 'structured',
  preserveHeadings: true,
  preserveLists: true,
  preserveQuotes: true,
  preserveCodeBlocks: false,
};

const richCapability: PlatformAIContext['capability'] = {
  formatTier: 'rich',
  preserveHeadings: true,
  preserveLists: true,
  preserveQuotes: true,
  preserveCodeBlocks: true,
};

const defaultAdaptation: PlatformAIContext['adaptation'] = {
  titleRequired: false,
  openingMode: 'hook',
  targetLength: 'medium',
  compressionRatio: 0.55,
  paragraphLength: 'short',
  tone: {
    formality: 45,
    warmth: 65,
    authority: 45,
    directness: 70,
  },
  tags: {
    enabled: true,
    count: 2,
    style: 'natural',
  },
  cta: {
    strength: 'soft',
    placement: 'end',
  },
};

const defaultAvoid = [
  'generic AI-sounding phrasing',
  'overly promotional copy',
  'inventing facts not present in the source draft',
] as const;

const microFeed = (audienceExpectation: string, maxLength: 'very-short' | 'short'): ContextOverride => ({
  archetype: 'micro-feed',
  audienceExpectation,
  capability: plainCapability,
  adaptation: {
    targetLength: maxLength,
    compressionRatio: maxLength === 'very-short' ? 0.18 : 0.28,
    paragraphLength: 'short',
    tone: { formality: 25, warmth: 65, directness: 90 },
    tags: { count: 1, style: 'hashtag' },
    cta: { strength: 'none', placement: 'none' },
  },
  structure: { bodyFieldName: 'post' },
  avoid: [...defaultAvoid, 'long paragraphs', 'thread-like overexplaining', 'hashtag stuffing'],
});

const article = (
  archetype: PlatformAIArchetype,
  audienceExpectation: string,
  options: Partial<ContextOverride> = {},
): ContextOverride => ({
  archetype,
  audienceExpectation,
  capability: options.capability ?? richCapability,
  adaptation: {
    titleRequired: true,
    openingMode: 'thesis',
    targetLength: 'full',
    compressionRatio: 0.95,
    paragraphLength: 'long',
    tone: { formality: 65, warmth: 55, authority: 60, directness: 45 },
    tags: { count: 3, style: 'keyword' },
    cta: { strength: 'medium', placement: 'end' },
    ...options.adaptation,
  },
  structure: {
    bodyFieldName: 'article',
    needsSummary: true,
    ...options.structure,
  },
  avoid: [...defaultAvoid, 'short social caption style', ...(options.avoid ?? [])],
});

const PLATFORM_CONTEXT_OVERRIDES: Record<string, ContextOverride> = {
  twitter: microFeed('fast-moving public timeline readers expecting concise, sharp updates', 'very-short'),
  threads: {
    ...microFeed('casual social feed readers expecting conversational thoughts', 'short'),
    archetype: 'micro-feed',
    adaptation: { ...microFeed('', 'short').adaptation, compressionRatio: 0.35, tags: { count: 0, style: 'none' } },
  },
  bluesky: microFeed('decentralized social readers expecting concise, human updates with low marketing tone', 'very-short'),
  weibo: {
    archetype: 'cn-feed',
    audienceExpectation: 'Chinese public social feed readers scanning for clear viewpoints and topical hooks',
    capability: plainCapability,
    adaptation: {
      targetLength: 'short',
      compressionRatio: 0.32,
      paragraphLength: 'short',
      tone: { formality: 25, warmth: 75, authority: 35, directness: 85 },
      tags: { count: 2, style: 'hashtag' },
      cta: { strength: 'soft', placement: 'end' },
    },
    structure: { bodyFieldName: 'post' },
    avoid: [...defaultAvoid, 'formal article structure', 'too many hashtags'],
  },
  toutiao: {
    archetype: 'cn-feed',
    audienceExpectation: 'Toutiao feed readers expecting dense, useful, recommendation-friendly short posts',
    capability: plainCapability,
    adaptation: {
      openingMode: 'summary',
      targetLength: 'short',
      compressionRatio: 0.4,
      tone: { formality: 45, warmth: 45, authority: 65, directness: 85 },
      tags: { count: 1, style: 'topic' },
    },
    structure: { bodyFieldName: 'post' },
    avoid: [...defaultAvoid, 'literary meandering', 'weak first sentence'],
  },
  facebook: {
    archetype: 'social-feed',
    audienceExpectation: 'global social feed readers, friends, followers, and casual scrollers expecting natural sharing',
    capability: plainCapability,
    adaptation: {
      targetLength: 'medium',
      compressionRatio: 0.55,
      paragraphLength: 'short',
      tone: { formality: 35, warmth: 80, authority: 40, directness: 70 },
      tags: { count: 1, style: 'natural' },
      cta: { strength: 'soft', placement: 'end' },
    },
    structure: { bodyFieldName: 'post' },
    avoid: [...defaultAvoid, 'corporate press-release tone', 'hashtag stuffing'],
  },
  instagram: {
    archetype: 'visual-caption',
    audienceExpectation: 'visual-first social readers who expect a strong caption hook tied to images',
    capability: plainCapability,
    adaptation: {
      openingMode: 'hook',
      targetLength: 'medium',
      compressionRatio: 0.45,
      paragraphLength: 'short',
      tone: { formality: 20, warmth: 85, authority: 35, directness: 65 },
      tags: { count: 5, style: 'hashtag' },
      cta: { strength: 'soft', placement: 'end' },
    },
    structure: { bodyFieldName: 'caption', imageRequired: true },
    avoid: [...defaultAvoid, 'long essay without visual hook', 'technical formatting', 'overly formal tone'],
  },
  linkedin: {
    archetype: 'professional-post',
    audienceExpectation: 'professional readers expecting practical insight, clear takeaways, and credible tone',
    capability: structuredCapability,
    adaptation: {
      titleMaxLength: 150,
      openingMode: 'summary',
      targetLength: 'medium',
      compressionRatio: 0.6,
      paragraphLength: 'medium',
      tone: { formality: 80, warmth: 40, authority: 75, directness: 60 },
      tags: { count: 3, style: 'keyword' },
      cta: { strength: 'medium', placement: 'end' },
    },
    structure: { bodyFieldName: 'post' },
    avoid: [...defaultAvoid, 'slang-heavy tone', 'clickbait', 'hashtag stuffing'],
  },
  reddit: {
    archetype: 'community-post',
    audienceExpectation: 'community readers expecting specific context, honest discussion, and low sales pressure',
    capability: structuredCapability,
    adaptation: {
      titleRequired: true,
      titleMaxLength: 300,
      targetLength: 'long',
      compressionRatio: 0.8,
      paragraphLength: 'medium',
      tone: { formality: 20, warmth: 70, authority: 30, directness: 75 },
      tags: { enabled: false, count: 0, style: 'none' },
      cta: { strength: 'none', placement: 'none' },
    },
    structure: { bodyFieldName: 'post' },
    avoid: [...defaultAvoid, 'marketing-style CTA', 'hashtags', 'sales tone', 'generic inspirational ending'],
  },
  douban: {
    archetype: 'community-note',
    audienceExpectation: 'Douban readers expecting personal observation, cultural context, and a reflective tone',
    capability: plainCapability,
    adaptation: {
      targetLength: 'medium',
      compressionRatio: 0.65,
      tone: { formality: 45, warmth: 75, authority: 35, directness: 45 },
      tags: { enabled: false, count: 0, style: 'none' },
      cta: { strength: 'none', placement: 'none' },
    },
    structure: { bodyFieldName: 'post' },
    avoid: [...defaultAvoid, 'hard selling', 'platform-growth language'],
  },
  okjike: {
    archetype: 'casual-feed',
    audienceExpectation: 'Jike readers expecting concise, casual, opinionated updates',
    capability: plainCapability,
    adaptation: {
      targetLength: 'short',
      compressionRatio: 0.42,
      tone: { formality: 20, warmth: 75, authority: 35, directness: 85 },
      tags: { count: 1, style: 'topic' },
    },
    structure: { bodyFieldName: 'post' },
    avoid: [...defaultAvoid, 'article-like structure', 'formal PR tone'],
  },
  xiaoheihe: {
    archetype: 'community-feed',
    audienceExpectation: 'gaming and interest-community readers expecting direct, practical, discussion-friendly content',
    capability: plainCapability,
    adaptation: {
      titleRequired: true,
      targetLength: 'medium',
      compressionRatio: 0.55,
      tone: { formality: 35, warmth: 65, authority: 45, directness: 80 },
      tags: { count: 2, style: 'topic' },
    },
    structure: { bodyFieldName: 'post' },
    avoid: [...defaultAvoid, 'generic advertising copy'],
  },
  xiaohongshu: {
    archetype: 'visual-lifestyle-article',
    audienceExpectation: 'Xiaohongshu readers expecting useful experience sharing, strong hook, and scannable points',
    capability: structuredCapability,
    adaptation: {
      titleRequired: true,
      openingMode: 'hook',
      targetLength: 'medium',
      compressionRatio: 0.7,
      paragraphLength: 'short',
      tone: { formality: 25, warmth: 85, authority: 55, directness: 75 },
      tags: { count: 5, style: 'hashtag' },
      cta: { strength: 'soft', placement: 'end' },
    },
    structure: { bodyFieldName: 'article' },
    avoid: [...defaultAvoid, 'dense academic paragraphs', 'cold corporate tone'],
  },
  'wechat-post': article('rich-social-post', 'WeChat feed readers expecting clear title-led image-text content', {
    structure: { bodyFieldName: 'article', needsSummary: true },
  }),
  wechat: article('longform-column', 'WeChat official account readers expecting polished longform with clear structure', {
    structure: { needsCover: true },
  }),
  'toutiao-article': article('news-feed-article', 'Toutiao article readers expecting clear information density and recommendation-friendly structure', {
    structure: { needsCover: true },
    adaptation: { tone: { formality: 55, authority: 70, directness: 80 }, openingMode: 'summary' },
    avoid: ['overly literary opening', 'vague title'],
  }),
  'baijiahao-article': article('news-feed-article', 'Baijiahao readers expecting searchable, clear, informative articles', {
    adaptation: { tone: { formality: 60, authority: 70, directness: 75 }, openingMode: 'summary' },
  }),
  'baijiahao-post': {
    archetype: 'cn-feed',
    audienceExpectation: 'Baijiahao dynamic readers expecting concise updates with a clear point',
    capability: plainCapability,
    adaptation: { targetLength: 'short', compressionRatio: 0.45, tone: { formality: 45, authority: 60, directness: 80 } },
    structure: { bodyFieldName: 'post' },
    avoid: [...defaultAvoid, 'long column structure'],
  },
  zhihu: article('knowledge-article', 'Zhihu readers expecting reasoned explanation, evidence, and clear structure', {
    capability: structuredCapability,
    adaptation: {
      targetLength: 'long',
      compressionRatio: 0.9,
      tone: { formality: 70, warmth: 40, authority: 75, directness: 60 },
      cta: { strength: 'none', placement: 'none' },
    },
    avoid: ['marketing CTA', 'unsupported claims', 'clickbait title'],
  }),
  'juejin-article': article('developer-article', 'developer readers expecting technical clarity, preserved structure, and actionable details', {
    capability: richCapability,
    adaptation: { tone: { formality: 65, authority: 80, directness: 75 }, cta: { strength: 'soft', placement: 'end' } },
    avoid: ['removing important technical steps', 'non-technical fluff'],
  }),
  'juejin-post': {
    archetype: 'developer-feed',
    audienceExpectation: 'developer feed readers expecting short technical updates or practical observations',
    capability: plainCapability,
    adaptation: { targetLength: 'short', compressionRatio: 0.35, tone: { formality: 45, authority: 70, directness: 85 }, tags: { count: 1, style: 'topic' } },
    structure: { bodyFieldName: 'post' },
    avoid: [...defaultAvoid, 'long tutorial format'],
  },
  csdn: article('developer-article', 'CSDN readers expecting tutorial-like, practical technical articles', {
    adaptation: { tone: { formality: 65, authority: 80, directness: 75 } },
    avoid: ['removing code-related context', 'excessive casual language'],
  }),
  bilibili: article('youth-column', 'Bilibili column readers expecting structured but lively articles', {
    capability: structuredCapability,
    adaptation: { tone: { formality: 40, warmth: 75, authority: 55, directness: 65 } },
  }),
  'bilibili-post': {
    archetype: 'youth-feed',
    audienceExpectation: 'Bilibili dynamic readers expecting lively, short, image-friendly updates',
    capability: plainCapability,
    adaptation: { titleRequired: true, targetLength: 'short', compressionRatio: 0.45, tone: { formality: 25, warmth: 85, authority: 40, directness: 75 }, tags: { count: 2, style: 'topic' } },
    structure: { bodyFieldName: 'post' },
    avoid: [...defaultAvoid, 'serious corporate tone'],
  },
  'zsxq-article': article('private-community-article', 'private community members expecting dense, high-signal content', {
    capability: structuredCapability,
    adaptation: { targetLength: 'long', tone: { formality: 55, warmth: 55, authority: 75, directness: 85 } },
    avoid: ['public marketing tone', 'empty inspirational phrasing'],
  }),
  'zsxq-post': {
    archetype: 'private-community-post',
    audienceExpectation: 'private community members expecting direct updates and actionable notes',
    capability: plainCapability,
    adaptation: { targetLength: 'medium', compressionRatio: 0.6, tone: { formality: 45, warmth: 60, authority: 70, directness: 90 }, tags: { count: 0, style: 'none' } },
    structure: { bodyFieldName: 'post' },
    avoid: [...defaultAvoid, 'public-facing promotional language'],
  },
  'substack-article': article('newsletter-article', 'newsletter subscribers expecting complete argument, strong opening, and clear takeaways', {
    adaptation: { titleMaxLength: 100, openingMode: 'hook', targetLength: 'full', compressionRatio: 0.95, tone: { formality: 60, warmth: 80, authority: 55, directness: 40 }, cta: { strength: 'strong', placement: 'inline' } },
  }),
  'substack-note': {
    archetype: 'newsletter-note',
    audienceExpectation: 'Substack note readers expecting short thoughts for subscribers',
    capability: plainCapability,
    adaptation: { targetLength: 'short', compressionRatio: 0.4, tone: { formality: 45, warmth: 75, authority: 50, directness: 70 }, tags: { count: 1, style: 'keyword' } },
    structure: { bodyFieldName: 'post' },
    avoid: [...defaultAvoid, 'full newsletter structure'],
  },
  medium: article('essay-article', 'Medium readers expecting polished essay-like articles with a clear thesis', {
    adaptation: { openingMode: 'thesis', targetLength: 'full', tone: { formality: 60, warmth: 60, authority: 60, directness: 45 } },
  }),
  wordpress: article('web-article', 'website or blog readers expecting SEO-friendly structure and complete information', {
    adaptation: { openingMode: 'summary', targetLength: 'full', tone: { formality: 60, authority: 65, directness: 65 } },
    avoid: ['social-feed-only phrasing'],
  }),
  note: article('jp-essay-column', 'note readers expecting warm, thoughtful essay or column writing with low sales pressure', {
    capability: structuredCapability,
    adaptation: { tone: { formality: 50, warmth: 85, authority: 45, directness: 35 }, cta: { strength: 'soft', placement: 'end' } },
    avoid: ['hard sell', 'overly aggressive title'],
  }),
  'naver-blog': article('kr-blog-article', 'Naver Blog readers expecting searchable blog structure and clear practical information', {
    capability: structuredCapability,
    adaptation: { openingMode: 'summary', tone: { formality: 55, warmth: 65, authority: 60, directness: 65 } },
  }),
  'brunch-story': article('kr-essay-column', 'Brunch Story readers expecting polished story-like column writing', {
    adaptation: { tone: { formality: 60, warmth: 75, authority: 45, directness: 35 }, tags: { count: 0, style: 'none' } },
    avoid: ['SEO-stuffed blog tone', 'hashtag stuffing'],
  }),
  sohu: article('media-column', 'Sohu media readers expecting clear media-column style articles', {
    capability: structuredCapability,
    adaptation: { openingMode: 'summary', tone: { formality: 60, authority: 65, directness: 70 } },
  }),
  sspai: article('premium-tech-essay', 'SSPAI readers expecting high-quality practical essays with clear structure and taste', {
    capability: structuredCapability,
    adaptation: { tone: { formality: 55, warmth: 60, authority: 70, directness: 65 } },
    avoid: ['clickbait', 'low-quality tutorial padding'],
  }),
  'weibo-article': article('cn-longform-social', 'Weibo article readers expecting complete but lighter social longform', {
    capability: structuredCapability,
    adaptation: { targetLength: 'long', compressionRatio: 0.85, tone: { formality: 45, warmth: 70, authority: 50, directness: 65 } },
  }),
};

const mergeAdaptation = (
  config: PlatformConfig,
  override: ContextOverride,
): PlatformAIContext['adaptation'] => ({
  ...defaultAdaptation,
  titleRequired: Boolean(config.selectors.titleInput) || override.adaptation.titleRequired === true,
  titleMaxLength: override.adaptation.titleMaxLength,
  ...override.adaptation,
  tone: {
    ...defaultAdaptation.tone,
    ...override.adaptation.tone,
  },
  tags: {
    ...defaultAdaptation.tags,
    ...override.adaptation.tags,
  },
  cta: {
    ...defaultAdaptation.cta,
    ...override.adaptation.cta,
  },
});

const buildContext = (config: PlatformConfig, override: ContextOverride): PlatformAIContext => ({
  platformId: config.id,
  platformName: config.name,
  archetype: override.archetype,
  audienceExpectation: override.audienceExpectation,
  capability: override.capability,
  adaptation: mergeAdaptation(config, override),
  structure: {
    needsSummary: false,
    needsCover: Boolean(config.selectors.coverImageUpload),
    needsDescription: false,
    bodyFieldName: config.contentTypes.includes('article') ? 'article' : 'post',
    imageRequired: false,
    supportsMultipleImages: Boolean(config.selectors.imageUpload && config.limits.imageCount && config.limits.imageCount > 1),
    maxImages: config.limits.imageCount,
    ...override.structure,
  },
  avoid: override.avoid,
});

export const getPlatformAIContext = (platformId: string): PlatformAIContext | null => {
  const config = allPlatformConfigs.find((candidate) => candidate.id === platformId);
  if (!config) return null;

  const override = PLATFORM_CONTEXT_OVERRIDES[platformId];
  if (!override) return null;

  return buildContext(config, override);
};

export const allPlatformAIContexts = allPlatformConfigs
  .map((config) => getPlatformAIContext(config.id))
  .filter((context): context is PlatformAIContext => Boolean(context));
