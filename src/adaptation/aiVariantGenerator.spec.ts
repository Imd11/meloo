import { describe, expect, it } from 'vitest';
import { allPlatformConfigs } from '@/platforms/configs';
import type { CanonicalDraft } from '@/shared/adaptationTypes';
import { getPlatformAIContext } from './platformAIContext';
import { generatePlatformVariantWithAI } from './aiVariantGenerator';

const draft: CanonicalDraft = {
  id: 'draft-1',
  sourceVersion: 3,
  contentType: 'post',
  title: '每日必看网站',
  content: 'https://www.producthunt.com/topics/marketing',
  coverImageDataUrl: 'data:image/png;base64,cover',
  imageDataUrls: ['data:image/png;base64,inline'],
  selectedPlatformIds: ['facebook'],
  updatedAt: 1,
};

describe('AI variant generator', () => {
  it('converts a successful DeepSeek Flash JSON response into a validated PlatformVariant', async () => {
    const config = allPlatformConfigs.find((candidate) => candidate.id === 'facebook');
    const context = getPlatformAIContext('facebook');
    expect(config).toBeDefined();
    expect(context).not.toBeNull();

    const requests: Array<{ url: string; init: RequestInit }> = [];
    const variant = await generatePlatformVariantWithAI({
      draft,
      platformConfig: config!,
      platformContext: context!,
      fetcher: async (url, init) => {
        requests.push({ url, init });
        return new Response(JSON.stringify({
          choices: [{
            message: {
              content: JSON.stringify({
                title: null,
                summary: null,
                body: 'A useful marketing discovery list for this week.',
                tags: ['marketing'],
                cta: 'Worth bookmarking.',
                warnings: [],
              }),
            },
          }],
        }), { status: 200 });
      },
    });

    expect(requests).toHaveLength(1);
    expect(JSON.parse(String(requests[0].init.body)).model).toBe('deepseek-v4-flash');
    expect(variant.platformId).toBe('facebook');
    expect(variant.generatedFrom).toBe('llm');
    expect(variant.status).toBe('ready');
    expect(variant.body).toBe('A useful marketing discovery list for this week.');
    expect(variant.tags).toEqual(['marketing']);
    expect(variant.coverImageDataUrl).toBe(draft.coverImageDataUrl);
    expect(variant.imageDataUrls).toEqual(draft.imageDataUrls);
  });

  it('returns a warning fallback variant using the source draft when AI generation fails', async () => {
    const config = allPlatformConfigs.find((candidate) => candidate.id === 'facebook');
    const context = getPlatformAIContext('facebook');
    expect(config).toBeDefined();
    expect(context).not.toBeNull();

    const variant = await generatePlatformVariantWithAI({
      draft,
      platformConfig: config!,
      platformContext: context!,
      fetcher: async () => {
        throw new Error('network down');
      },
    });

    expect(variant.platformId).toBe('facebook');
    expect(variant.generatedFrom).toBe('hybrid');
    expect(variant.status).toBe('warning');
    expect(variant.title).toBe(draft.title);
    expect(variant.body).toBe(draft.content);
    expect(variant.issues).toContainEqual({
      level: 'warning',
      code: 'platform_unavailable',
      message: 'AI 生成失败，当前使用母稿原文',
    });
  });
});
