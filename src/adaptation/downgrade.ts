import type { NormalizedDraft, NormalizedBlock, ContentFormatTier } from '@/shared/adaptationTypes';

/** 根据 formatTier 将内容降级 */
export const applyFormatDowngrade = (
  draft: NormalizedDraft,
  formatTier: ContentFormatTier,
): NormalizedDraft => {
  if (formatTier === 'rich') {
    return draft;
  }

  const downgradedBlocks = draft.normalizedBlocks.map((block): NormalizedBlock => {
    switch (block.type) {
      case 'heading':
        if (formatTier === 'structured') {
          return block.level <= 2 ? block : { type: 'paragraph', text: block.text };
        }
        return { type: 'paragraph', text: block.text };

      case 'quote':
        if (formatTier === 'plain') {
          return { type: 'paragraph', text: block.text };
        }
        return block;

      case 'code':
        if (formatTier === 'plain') {
          return { type: 'paragraph', text: `[代码: ${block.text.slice(0, 50)}]` };
        }
        return block;

      case 'list':
        if (formatTier === 'plain') {
          return {
            type: 'paragraph',
            text: block.items.map((item) => `• ${item}`).join(' '),
          };
        }
        return block;

      default:
        return block;
    }
  });

  return {
    ...draft,
    normalizedBlocks: downgradedBlocks,
  };
};

export const sanitizeInlineMarkdown = (text: string): string => {
  return text
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/<((?:https?:\/\/|mailto:)[^>]+)>/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, '$1$2')
    .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?:;]|$)/g, '$1$2')
    .replace(/\\([\\`*_{}\[\]()#+.!-])/g, '$1')
    .trim();
};

const renderRichTextBlock = (block: NormalizedBlock): string => {
  switch (block.type) {
    case 'paragraph':
      return block.text;
    case 'heading':
      return `${'#'.repeat(block.level)} ${block.text}`;
    case 'quote':
      return `> ${block.text}`;
    case 'list':
      return block.items.map((item, index) => block.ordered ? `${index + 1}. ${item}` : `- ${item}`).join('\n');
    case 'code':
      return `\`\`\`${block.lang ?? ''}\n${block.text}\n\`\`\``;
    case 'divider':
      return '---';
  }
};

const renderStructuredTextBlock = (block: NormalizedBlock): string => {
  switch (block.type) {
    case 'paragraph':
      return sanitizeInlineMarkdown(block.text);
    case 'heading':
      return sanitizeInlineMarkdown(block.text);
    case 'quote':
      return `引用：${sanitizeInlineMarkdown(block.text)}`;
    case 'list':
      return block.items
        .map((item, index) => {
          const marker = block.ordered ? `${index + 1}.` : '•';
          return `${marker} ${sanitizeInlineMarkdown(item)}`;
        })
        .join('\n');
    case 'code':
      return ['代码：', block.text.trim()].filter(Boolean).join('\n');
    case 'divider':
      return '────────';
  }
};

const renderPlainTextBlock = (block: NormalizedBlock): string => {
  switch (block.type) {
    case 'paragraph':
      return sanitizeInlineMarkdown(block.text);
    case 'heading':
      return sanitizeInlineMarkdown(block.text);
    case 'quote':
      return sanitizeInlineMarkdown(block.text);
    case 'list':
      return block.items.map((item) => `• ${sanitizeInlineMarkdown(item)}`).join('\n');
    case 'code':
      return `代码：${block.text.replace(/\s+/g, ' ').trim()}`;
    case 'divider':
      return '';
  }
};

/** 将 NormalizedBlock[] 转换回文本 */
export const blocksToText = (
  blocks: NormalizedBlock[],
  formatTier: ContentFormatTier = 'rich',
): string => {
  const renderer = formatTier === 'rich'
    ? renderRichTextBlock
    : formatTier === 'structured'
      ? renderStructuredTextBlock
      : renderPlainTextBlock;

  return blocks
    .map(renderer)
    .filter((blockText) => blockText.trim().length > 0)
    .join('\n\n');
};
