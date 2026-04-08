import type { NormalizedDraft, NormalizedBlock } from '@/shared/adaptationTypes';

/** 将母稿内容解析为标准化中间结构 */
export const normalizeDraft = (
  title: string | undefined,
  content: string,
): NormalizedDraft => {
  const normalizedTitle = title?.trim() ?? '';
  const blocks = parseContentToBlocks(content);
  const topics = extractTopics(normalizedTitle + ' ' + content);
  const language = detectLanguage(content);
  const intent = estimateIntent(content);

  return {
    normalizedTitle,
    normalizedBlocks: blocks,
    normalizedAssets: [],
    detectedTopics: topics,
    detectedLanguage: language,
    estimatedIntent: intent,
  };
};

const parseContentToBlocks = (content: string): NormalizedBlock[] => {
  const lines = content.split('\n');
  const blocks: NormalizedBlock[] = [];
  let currentParagraph = '';

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed) {
      if (currentParagraph) {
        blocks.push({ type: 'paragraph', text: currentParagraph.trim() });
        currentParagraph = '';
      }
      continue;
    }

    // Heading: ## 标题
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      if (currentParagraph) {
        blocks.push({ type: 'paragraph', text: currentParagraph.trim() });
        currentParagraph = '';
      }
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6,
        text: headingMatch[2].trim(),
      });
      continue;
    }

    // Quote: > 引用文本
    if (trimmed.startsWith('> ')) {
      if (currentParagraph) {
        blocks.push({ type: 'paragraph', text: currentParagraph.trim() });
        currentParagraph = '';
      }
      blocks.push({ type: 'quote', text: trimmed.slice(2).trim() });
      continue;
    }

    // List: - item 或 1. item
    const listMatch = trimmed.match(/^([-+*]|\d+\.)\s+(.+)$/);
    if (listMatch) {
      if (currentParagraph) {
        blocks.push({ type: 'paragraph', text: currentParagraph.trim() });
        currentParagraph = '';
      }
      const ordered = /\d/.test(listMatch[1]);
      // 收集连续的 list 项
      const items: string[] = [listMatch[2]];
      // 简化处理：单行 list
      blocks.push({ type: 'list', ordered, items });
      continue;
    }

    // Divider: --- 或 ***
    if (/^[-*]{3,}$/.test(trimmed)) {
      if (currentParagraph) {
        blocks.push({ type: 'paragraph', text: currentParagraph.trim() });
        currentParagraph = '';
      }
      blocks.push({ type: 'divider' });
      continue;
    }

    currentParagraph += (currentParagraph ? ' ' : '') + trimmed;
  }

  if (currentParagraph) {
    blocks.push({ type: 'paragraph', text: currentParagraph.trim() });
  }

  return blocks;
};

/** 简易关键词提取 */
const extractTopics = (text: string): string[] => {
  // 匹配中文词、英文词
  const words = text.match(/[\u4e00-\u9fa5a-zA-Z0-9]{2,}/g) ?? [];
  const freq: Record<string, number> = {};
  for (const w of words) {
    freq[w] = (freq[w] ?? 0) + 1;
  }
  return Object.entries(freq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([w]) => w);
};

/** 检测语言 */
const detectLanguage = (content: string): 'zh' | 'en' | 'mixed' => {
  const zhChars = (content.match(/[\u4e00-\u9fa5]/g) ?? []).length;
  const enWords = (content.match(/[a-zA-Z]{3,}/g) ?? []).length;
  if (zhChars > enWords * 2) return 'zh';
  if (enWords > zhChars * 2) return 'en';
  return 'mixed';
};

/** 估算内容意图 */
const estimateIntent = (content: string): NormalizedDraft['estimatedIntent'] => {
  const lower = content.toLowerCase();
  if (lower.includes('how to') || lower.includes('如何') || lower.includes('教程') || lower.includes('步骤')) {
    return 'explain';
  }
  if (lower.includes('buy') || lower.includes('推荐') || lower.includes('必选') || lower.includes('必备')) {
    return 'persuade';
  }
  if (lower.includes('lol') || lower.includes('哈哈哈') || lower.includes('笑死') || lower.includes('太搞笑')) {
    return 'entertain';
  }
  return 'inform';
};
