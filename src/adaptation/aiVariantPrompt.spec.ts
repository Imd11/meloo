import { describe, expect, it } from 'vitest';
import { getPlatformAIContext } from './platformAIContext';
import { buildAIVariantMessages } from './aiVariantPrompt';

describe('AI variant prompt', () => {
  it('includes Meloo strategy, platform context, draft, and JSON-only output rules', () => {
    const context = getPlatformAIContext('facebook');
    expect(context).not.toBeNull();

    const messages = buildAIVariantMessages({
      context: context!,
      draft: {
        title: '每日必看网站',
        content: 'https://www.producthunt.com/topics/marketing',
        hasCoverImage: false,
        imageCount: 0,
      },
    });

    const source = messages.map((message) => message.content).join('\n');
    expect(source).toContain('Meloo 三层策略');
    expect(source).toContain('Facebook');
    expect(source).toContain('social-feed');
    expect(source).toContain('generic AI-sounding phrasing');
    expect(source).toContain('每日必看网站');
    expect(source).toContain('只返回 JSON');
    expect(source).toContain('"title"');
    expect(source).toContain('"warnings"');
  });

  it('passes visual caption guidance for Instagram', () => {
    const context = getPlatformAIContext('instagram');
    expect(context).not.toBeNull();

    const messages = buildAIVariantMessages({
      context: context!,
      draft: { title: '', content: 'A launch note', hasCoverImage: true, imageCount: 2 },
    });

    const source = messages.map((message) => message.content).join('\n');
    expect(source).toContain('visual-caption');
    expect(source).toContain('visual-first');
    expect(source).toContain('caption');
  });

  it('passes anti-marketing guidance for Reddit', () => {
    const context = getPlatformAIContext('reddit');
    expect(context).not.toBeNull();

    const messages = buildAIVariantMessages({
      context: context!,
      draft: { title: 'Question', content: 'What changed?', hasCoverImage: false, imageCount: 0 },
    });

    const source = messages.map((message) => message.content).join('\n');
    expect(source).toContain('community-post');
    expect(source).toContain('marketing-style CTA');
    expect(source).toContain('hashtags');
  });
});
