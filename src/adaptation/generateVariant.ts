import type {
  NormalizedDraft,
  PlatformVariant,
  PlatformAdaptationProfile,
  PlatformVariantIssue,
  PlatformVariantStatus,
} from '@/shared/adaptationTypes';
import { applyFormatDowngrade, blocksToText, sanitizeInlineMarkdown } from './downgrade';

export interface GenerationInput {
  draft: NormalizedDraft;
  profile: PlatformAdaptationProfile;
  platformId: string;
  sourceVersion: number;
}

export const generateVariant = (input: GenerationInput): PlatformVariant => {
  const { draft, profile, platformId, sourceVersion } = input;
  const issues: PlatformVariantIssue[] = [];

  // Step 1: 应用格式降级
  const downgraded = applyFormatDowngrade(draft, profile.formatTier);

  // Step 2: 生成标题
  const title = generateTitle(draft.normalizedTitle, profile, issues);

  // Step 3: 生成开头
  const opening = generateOpening(downgraded, profile);

  // Step 4: 生成正文（应用压缩比）
  const body = generateBody(downgraded, profile);

  // Step 5: 生成标签
  const tags = generateTags(draft.detectedTopics, profile);

  // Step 6: 生成 CTA
  const cta = generateCta(profile);

  // Step 7: 组装最终文本
  const finalBody = combineBody(opening, body, profile);

  // Step 8: 确定状态
  let status: PlatformVariantStatus = 'ready';
  if (issues.some((i) => i.level === 'blocked')) {
    status = 'blocked';
  } else if (issues.length > 0) {
    status = 'warning';
  }

  return {
    platformId,
    sourceVersion,
    status,
    generatedFrom: 'rules',
    title: title ?? undefined,
    body: finalBody,
    tags,
    cta: cta ?? undefined,
    imageDataUrls: [],
    issues,
    updatedAt: Date.now(),
  };
};

const generateTitle = (
  originalTitle: string,
  profile: PlatformAdaptationProfile,
  issues: PlatformVariantIssue[],
): string | null => {
  if (!profile.title.required && !originalTitle) {
    return null;
  }

  if (profile.title.required && !originalTitle) {
    issues.push({
      level: 'blocked',
      code: 'title_missing',
      message: '该平台必须提供标题',
    });
    return null;
  }

  let title = sanitizeInlineMarkdown(originalTitle);

  if (profile.title.maxLength && title.length > profile.title.maxLength) {
    if (profile.title.style === 'punchy') {
      title = title.slice(0, profile.title.maxLength - 3) + '...';
    } else {
      const truncated = title.slice(0, profile.title.maxLength);
      const lastPunct = Math.max(
        truncated.lastIndexOf('。'),
        truncated.lastIndexOf('，'),
        truncated.lastIndexOf('.'),
      );
      title = lastPunct > profile.title.maxLength * 0.6
        ? title.slice(0, lastPunct + 1)
        : truncated + '...';
    }
    issues.push({
      level: 'warning',
      code: 'title_too_long',
      message: `标题已截断至 ${profile.title.maxLength} 字`,
    });
  }

  title = applyTitleStyle(title, profile.title.style);

  return title;
};

const applyTitleStyle = (
  title: string,
  style: PlatformAdaptationProfile['title']['style'],
): string => {
  switch (style) {
    case 'punchy':
      return title
        .replace(/^(我觉得|我认为|我想|可能)/, '')
        .replace(/的哦|呀|啊$/, '');
    case 'informative':
      return title.replace(/[!?~]$/, '');
    case 'professional':
      return title.replace(/[\u{1F300}-\u{1F9FF}]/gu, '').replace(/yyds|绝了|太可了/g, '');
    default:
      return title;
  }
};

const generateOpening = (
  draft: NormalizedDraft,
  profile: PlatformAdaptationProfile,
): string => {
  const { mode, length } = profile.opening;
  const firstParagraph = draft.normalizedBlocks.find((b) => b.type === 'paragraph');

  if (mode === 'none' || !firstParagraph) return '';

  const sampleText = sanitizeInlineMarkdown(firstParagraph.text);

  switch (mode) {
    case 'hook':
      const hook = sampleText.split(/[。！？.!?]/)[0] ?? sampleText;
      return length === 'short' ? hook : hook + '...';
    case 'summary':
      const limit = length === 'short' ? 30 : 60;
      return sampleText.slice(0, limit) + (sampleText.length > limit ? '...' : '');
    case 'thesis':
      return length === 'short' ? sampleText.slice(0, 50) : sampleText.slice(0, 150);
    default:
      return '';
  }
};

const generateBody = (
  draft: NormalizedDraft,
  profile: PlatformAdaptationProfile,
): string => {
  const { compressionRatio } = profile.body;
  const fullText = blocksToText(draft.normalizedBlocks, profile.formatTier);

  if (compressionRatio >= 1.0) {
    return fullText;
  }

  const targetLength = Math.floor(fullText.length * compressionRatio);
  if (targetLength >= fullText.length) return fullText;

  // 在句子边界截断
  const sentences = fullText.split(/(?<=[。！？.!?]\s)/);
  let accumulated = '';
  for (const sentence of sentences) {
    if (accumulated.length + sentence.length > targetLength) break;
    accumulated += sentence;
  }
  return accumulated || fullText.slice(0, targetLength);
};

const generateTags = (
  detectedTopics: readonly string[],
  profile: PlatformAdaptationProfile,
): readonly string[] => {
  if (!profile.tags.enabled) return [];

  const { count, style } = profile.tags;
  let tags = detectedTopics.slice(0, count);

  if (style === 'conversational') {
    tags = tags.map((t) => `#${t}`);
  }

  return tags;
};

const generateCta = (profile: PlatformAdaptationProfile): string | null => {
  const { strength, placement } = profile.cta;

  if (placement === 'none' || strength === 'none') return null;

  const ctaTexts: Record<string, string[]> = {
    soft: ['欢迎交流', '欢迎讨论', '欢迎留言'],
    medium: ['欢迎关注', '觉得有用的话点个赞吧', '欢迎交流讨论'],
    strong: ['赶紧试试', '你也可以', '别犹豫了'],
  };

  const candidates = ctaTexts[strength] ?? [];
  return candidates[Math.floor(Math.random() * candidates.length)] ?? null;
};

const combineBody = (
  opening: string,
  body: string,
  profile: PlatformAdaptationProfile,
): string => {
  if (!opening) return body;

  if (profile.opening.mode === 'thesis') {
    return opening + '\n\n' + body;
  }

  return body;
};
