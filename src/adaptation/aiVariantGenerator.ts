import type { CanonicalDraft, PlatformVariant } from '@/shared/adaptationTypes';
import type { PlatformConfig } from '@/shared/types';
import { validateVariant } from './validateVariant';
import { buildAIVariantMessages } from './aiVariantPrompt';
import type { PlatformAIContext } from './platformAIContext';

export const DEEPSEEK_CHAT_COMPLETIONS_URL = 'https://api.deepseek.com/v1/chat/completions';
export const DEEPSEEK_FLASH_MODEL_ID = 'deepseek-v4-flash';

export type AIVariantFetcher = (url: string, init: RequestInit) => Promise<Response>;

export interface GeneratePlatformVariantWithAIOptions {
  readonly draft: CanonicalDraft;
  readonly platformConfig: PlatformConfig;
  readonly platformContext: PlatformAIContext;
  readonly fetcher: AIVariantFetcher;
  readonly headers?: HeadersInit;
}

interface DeepSeekResponse {
  readonly choices?: ReadonlyArray<{
    readonly message?: {
      readonly content?: string | null;
    };
  }>;
}

interface AIVariantJson {
  readonly title?: string | null;
  readonly summary?: string | null;
  readonly body?: string;
  readonly tags?: readonly string[];
  readonly cta?: string | null;
  readonly warnings?: readonly string[];
}

const cleanOptionalText = (value: unknown): string | undefined => (
  typeof value === 'string' && value.trim() ? value.trim() : undefined
);

const cleanTags = (value: unknown): readonly string[] => (
  Array.isArray(value)
    ? value.filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0).map((tag) => tag.trim())
    : []
);

const parseAIContent = (content: string): AIVariantJson => {
  const trimmed = content.trim();
  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(withoutFence) as AIVariantJson;
};

const fallbackVariant = (
  draft: CanonicalDraft,
  platformConfig: PlatformConfig,
): PlatformVariant => validateVariant({
  platformId: platformConfig.id,
  sourceVersion: draft.sourceVersion,
  status: 'warning',
  generatedFrom: 'hybrid',
  title: cleanOptionalText(draft.title),
  body: draft.content,
  tags: [],
  coverImageDataUrl: draft.coverImageDataUrl,
  imageDataUrls: draft.imageDataUrls,
  target: draft.selectedTargets?.[platformConfig.id],
  issues: [{
    level: 'warning',
    code: 'platform_unavailable',
    message: 'AI 生成失败，当前使用母稿原文',
  }],
  updatedAt: Date.now(),
}, platformConfig);

export const generatePlatformVariantWithAI = async (
  options: GeneratePlatformVariantWithAIOptions,
): Promise<PlatformVariant> => {
  const { draft, platformConfig, platformContext, fetcher, headers } = options;

  try {
    const messages = buildAIVariantMessages({
      context: platformContext,
      draft: {
        title: draft.title,
        content: draft.content,
        hasCoverImage: Boolean(draft.coverImageDataUrl),
        imageCount: draft.imageDataUrls.length,
      },
    });

    const response = await fetcher(DEEPSEEK_CHAT_COMPLETIONS_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: DEEPSEEK_FLASH_MODEL_ID,
        response_format: { type: 'json_object' },
        messages,
      }),
    });

    if (!response.ok) {
      throw new Error(`AI generation failed with status ${response.status}`);
    }

    const completion = await response.json() as DeepSeekResponse;
    const content = completion.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error('AI generation returned no content');
    }

    const aiJson = parseAIContent(content);
    const body = cleanOptionalText(aiJson.body);
    if (!body) {
      throw new Error('AI generation returned no body');
    }

    const warnings = Array.isArray(aiJson.warnings) ? aiJson.warnings.filter((warning): warning is string => typeof warning === 'string' && warning.trim().length > 0) : [];
    const variant: PlatformVariant = {
      platformId: platformConfig.id,
      sourceVersion: draft.sourceVersion,
      status: warnings.length > 0 ? 'warning' : 'ready',
      generatedFrom: 'llm',
      title: cleanOptionalText(aiJson.title),
      summary: cleanOptionalText(aiJson.summary),
      body,
      tags: cleanTags(aiJson.tags),
      cta: cleanOptionalText(aiJson.cta),
      coverImageDataUrl: draft.coverImageDataUrl,
      imageDataUrls: draft.imageDataUrls,
      target: draft.selectedTargets?.[platformConfig.id],
      issues: warnings.map((warning) => ({
        level: 'warning',
        code: 'field_mapping_failed',
        message: warning,
      })),
      updatedAt: Date.now(),
    };

    return validateVariant(variant, platformConfig);
  } catch {
    return fallbackVariant(draft, platformConfig);
  }
};
