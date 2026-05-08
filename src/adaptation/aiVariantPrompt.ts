import type { PlatformAIContext } from './platformAIContext';

export interface AIVariantDraftContext {
  readonly title?: string;
  readonly content: string;
  readonly hasCoverImage: boolean;
  readonly imageCount: number;
}

export interface AIVariantPromptInput {
  readonly context: PlatformAIContext;
  readonly draft: AIVariantDraftContext;
}

export interface ChatMessage {
  readonly role: 'system' | 'user';
  readonly content: string;
}

const OUTPUT_SCHEMA = {
  title: 'string|null',
  summary: 'string|null',
  body: 'string',
  tags: ['string'],
  cta: 'string|null',
  warnings: ['string'],
};

export const buildAIVariantMessages = (input: AIVariantPromptInput): ChatMessage[] => {
  const { context, draft } = input;

  return [
    {
      role: 'system',
      content: [
        '你是 Meloo 的平台内容适配器。',
        '你的任务是把同一份母稿改写成适合指定平台的发布版本。',
        '',
        'Meloo 三层策略：',
        '1. 内容能力层：根据平台能力在 rich / structured / plain 之间降级，不输出目标平台装不下的格式。',
        '2. 平台适配层：根据平台语境调整标题、开头、正文长度、语气、标签和 CTA。',
        '3. 结构适配层：把内容映射到 title / summary / body / tags / cta / media 这些平台字段。',
        '',
        '规则：',
        '- 只使用母稿中已有的信息，不要编造事实、数字、案例或链接。',
        '- 必须遵守平台 context 中的能力、语气、长度、字段和 avoid 要求。',
        '- 如果某个字段不适合该平台，返回 null 或空数组。',
        '- 只返回 JSON，不要返回 Markdown，不要返回解释文字。',
      ].join('\n'),
    },
    {
      role: 'user',
      content: JSON.stringify(
        {
          platformContext: context,
          sourceDraft: {
            title: draft.title?.trim() || null,
            content: draft.content,
            media: {
              hasCoverImage: draft.hasCoverImage,
              imageCount: draft.imageCount,
            },
          },
          outputSchema: OUTPUT_SCHEMA,
        },
        null,
        2,
      ),
    },
  ];
};
