export type MarkdownBlockType =
  | 'paragraph'
  | 'heading'
  | 'blockquote'
  | 'bulleted-list'
  | 'numbered-list'
  | 'task-list'
  | 'code-block'
  | 'divider'
  | 'table'
  | 'raw-markdown';

export interface BaseBlock {
  id: string;
  type: MarkdownBlockType;
}

export interface ParagraphBlock extends BaseBlock {
  type: 'paragraph';
  text: string;
}

export interface HeadingBlock extends BaseBlock {
  type: 'heading';
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
}

export interface BlockquoteBlock extends BaseBlock {
  type: 'blockquote';
  text: string;
}

export interface BulletedListBlock extends BaseBlock {
  type: 'bulleted-list';
  items: string[];
}

export interface NumberedListBlock extends BaseBlock {
  type: 'numbered-list';
  items: string[];
}

export interface TaskListBlock extends BaseBlock {
  type: 'task-list';
  items: Array<{ checked: boolean; text: string }>;
}

export interface CodeBlock extends BaseBlock {
  type: 'code-block';
  code: string;
  language?: string;
}

export interface DividerBlock extends BaseBlock {
  type: 'divider';
}

export interface TableBlock extends BaseBlock {
  type: 'table';
  raw: string;
}

export interface RawMarkdownBlock extends BaseBlock {
  type: 'raw-markdown';
  raw: string;
}

export type MarkdownBlock =
  | ParagraphBlock
  | HeadingBlock
  | BlockquoteBlock
  | BulletedListBlock
  | NumberedListBlock
  | TaskListBlock
  | CodeBlock
  | DividerBlock
  | TableBlock
  | RawMarkdownBlock;

const createBlockId = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `block-${Math.random().toString(36).slice(2, 11)}`;

const normalizeMarkdown = (markdown: string): string => markdown.replace(/\r\n?/g, '\n');

const stripTrailingBlankLines = (lines: string[]): string[] => {
  const copy = [...lines];
  while (copy.length > 0 && copy[copy.length - 1].trim() === '') {
    copy.pop();
  }
  return copy;
};

const createParagraphBlock = (text: string, id = createBlockId()): ParagraphBlock => ({
  id,
  type: 'paragraph',
  text,
});

const createRawBlock = (raw: string, id = createBlockId()): RawMarkdownBlock => ({
  id,
  type: 'raw-markdown',
  raw,
});

const createTableBlock = (raw: string, id = createBlockId()): TableBlock => ({
  id,
  type: 'table',
  raw,
});

const isDividerLine = (line: string): boolean => /^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line);
const isHeadingLine = (line: string): boolean => /^\s{0,3}#{1,6}\s+/.test(line);
const isQuoteLine = (line: string): boolean => /^\s*>\s?/.test(line);
const isTaskLine = (line: string): boolean => /^\s*[-*+]\s+\[( |x|X)\]\s+/.test(line);
const isBulletLine = (line: string): boolean => /^\s*[-*+]\s+/.test(line) && !isTaskLine(line);
const isNumberedLine = (line: string): boolean => /^\s*\d+\.\s+/.test(line);
const isFencedCodeStart = (line: string): boolean => /^\s*(```|~~~)/.test(line);

const isTableStart = (lines: string[], index: number): boolean => {
  const current = lines[index]?.trim() ?? '';
  const next = lines[index + 1]?.trim() ?? '';
  return current.includes('|') && /^:?-{3,}:?(?:\s*\|\s*:?-{3,}:?)+$/.test(next.replace(/^\||\|$/g, '').trim());
};

const isHtmlLikeBlock = (line: string): boolean => /^\s*<([a-zA-Z][\w-]*)(\s|>|\/>)/.test(line);
export const isStandaloneImageHtml = (value: string): boolean =>
  /^\s*<img\b[\s\S]*\/?>\s*$/i.test(value.trim());

export const serializeBlockToMarkdown = (block: MarkdownBlock): string => {
  switch (block.type) {
    case 'paragraph':
      return block.text.trimEnd();
    case 'heading':
      return `${'#'.repeat(block.level)} ${block.text.trim()}`.trimEnd();
    case 'blockquote':
      return block.text
        .split('\n')
        .map((line) => `> ${line}`.trimEnd())
        .join('\n');
    case 'bulleted-list':
      return block.items.map((item) => `- ${item}`.trimEnd()).join('\n');
    case 'numbered-list':
      return block.items.map((item, index) => `${index + 1}. ${item}`.trimEnd()).join('\n');
    case 'task-list':
      return block.items
        .map((item) => `- [${item.checked ? 'x' : ' '}] ${item.text}`.trimEnd())
        .join('\n');
    case 'code-block':
      return `\`\`\`${block.language?.trim() ?? ''}\n${block.code.replace(/\n$/, '')}\n\`\`\``;
    case 'divider':
      return '---';
    case 'table':
      return block.raw.trimEnd();
    case 'raw-markdown':
      return block.raw.trimEnd();
  }
};

export const serializeBlocksToMarkdown = (blocks: readonly MarkdownBlock[]): string => {
  const body = blocks
    .map(serializeBlockToMarkdown)
    .filter((chunk) => chunk.trim().length > 0 || chunk === '---')
    .join('\n\n');

  return body.trim();
};

export const parseMarkdownToBlocks = (markdown: string): MarkdownBlock[] => {
  const normalized = normalizeMarkdown(markdown).replace(/^\uFEFF/, '');
  if (!normalized.trim()) {
    return [createParagraphBlock('')];
  }

  const lines = normalized.split('\n');
  const blocks: MarkdownBlock[] = [];
  let index = 0;

  const pushParagraph = (paragraphLines: string[]): void => {
    const text = stripTrailingBlankLines(paragraphLines).join('\n');
    blocks.push(createParagraphBlock(text));
  };

  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();

    if (!trimmed) {
      index += 1;
      continue;
    }

    if (isFencedCodeStart(line)) {
      const openingFence = line.match(/^\s*(```|~~~)/)?.[1] ?? '```';
      const language = line.trim().slice(openingFence.length).trim() || undefined;
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length && !new RegExp(`^\\s*${openingFence}`).test(lines[index])) {
        codeLines.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) index += 1;
      blocks.push({
        id: createBlockId(),
        type: 'code-block',
        code: codeLines.join('\n'),
        language,
      });
      continue;
    }

    if (isDividerLine(line)) {
      blocks.push({ id: createBlockId(), type: 'divider' });
      index += 1;
      continue;
    }

    if (isTableStart(lines, index)) {
      const rawLines: string[] = [line];
      index += 1;
      while (index < lines.length && lines[index].trim() !== '') {
        rawLines.push(lines[index]);
        index += 1;
      }
      blocks.push(createTableBlock(rawLines.join('\n')));
      continue;
    }

    if (isHtmlLikeBlock(line) && !isStandaloneImageHtml(line)) {
      const rawLines: string[] = [line];
      index += 1;
      while (index < lines.length && lines[index].trim() !== '') {
        rawLines.push(lines[index]);
        index += 1;
      }
      blocks.push(createRawBlock(rawLines.join('\n')));
      continue;
    }

    if (isHeadingLine(line)) {
      const match = line.match(/^\s{0,3}(#{1,6})\s+(.*)$/);
      const level = (match?.[1].length ?? 1) as HeadingBlock['level'];
      blocks.push({
        id: createBlockId(),
        type: 'heading',
        level,
        text: match?.[2] ?? '',
      });
      index += 1;
      continue;
    }

    if (isQuoteLine(line)) {
      const quoteLines: string[] = [];
      while (index < lines.length && (lines[index].trim() === '' || isQuoteLine(lines[index]))) {
        quoteLines.push(lines[index].replace(/^\s*>\s?/, ''));
        index += 1;
      }
      blocks.push({
        id: createBlockId(),
        type: 'blockquote',
        text: stripTrailingBlankLines(quoteLines).join('\n'),
      });
      continue;
    }

    if (isTaskLine(line)) {
      const items: TaskListBlock['items'] = [];
      while (index < lines.length && isTaskLine(lines[index])) {
        const match = lines[index].match(/^\s*[-*+]\s+\[( |x|X)\]\s+(.*)$/);
        items.push({
          checked: Boolean(match && /x/i.test(match[1])),
          text: match?.[2] ?? '',
        });
        index += 1;
      }
      blocks.push({ id: createBlockId(), type: 'task-list', items });
      continue;
    }

    if (isBulletLine(line)) {
      const items: string[] = [];
      while (index < lines.length && isBulletLine(lines[index])) {
        items.push(lines[index].replace(/^\s*[-*+]\s+/, ''));
        index += 1;
      }
      blocks.push({ id: createBlockId(), type: 'bulleted-list', items });
      continue;
    }

    if (isNumberedLine(line)) {
      const items: string[] = [];
      while (index < lines.length && isNumberedLine(lines[index])) {
        items.push(lines[index].replace(/^\s*\d+\.\s+/, ''));
        index += 1;
      }
      blocks.push({ id: createBlockId(), type: 'numbered-list', items });
      continue;
    }

    const paragraphLines: string[] = [];
    while (
      index < lines.length &&
      lines[index].trim() !== '' &&
      !isFencedCodeStart(lines[index]) &&
      !isDividerLine(lines[index]) &&
      !isHeadingLine(lines[index]) &&
      !isQuoteLine(lines[index]) &&
      !isTaskLine(lines[index]) &&
      !isBulletLine(lines[index]) &&
      !isNumberedLine(lines[index]) &&
      !isTableStart(lines, index) &&
      !(isHtmlLikeBlock(lines[index]) && !isStandaloneImageHtml(lines[index]))
    ) {
      paragraphLines.push(lines[index]);
      index += 1;
    }
    pushParagraph(paragraphLines);
  }

  return blocks.length > 0 ? blocks : [createParagraphBlock('')];
};

const getBlockPlainText = (block: MarkdownBlock): string => {
  switch (block.type) {
    case 'paragraph':
    case 'heading':
    case 'blockquote':
      return block.text;
    case 'bulleted-list':
    case 'numbered-list':
      return block.items.join('\n');
    case 'task-list':
      return block.items.map((item) => item.text).join('\n');
    case 'code-block':
      return block.code;
    case 'divider':
      return '';
    case 'table':
      return block.raw;
    case 'raw-markdown':
      return block.raw;
  }
};

const toTableCellMarkdown = (value: string): string =>
  value
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('<br>')
    .replace(/\|/g, '\\|');

const createDefaultTableMarkdown = (firstCellValue: string): string =>
  [
    '|  |  |  |',
    '| --- | --- | --- |',
    `| ${toTableCellMarkdown(firstCellValue)} |  |  |`,
    '|  |  |  |',
  ].join('\n');

export const transformBlockType = (
  block: MarkdownBlock,
  target:
    | 'paragraph'
    | 'heading-1'
    | 'heading-2'
    | 'heading-3'
    | 'blockquote'
    | 'bulleted-list'
    | 'numbered-list'
    | 'task-list'
    | 'code-block'
    | 'table'
    | 'divider'
): MarkdownBlock => {
  const plainText = getBlockPlainText(block).trimEnd();
  const listItems = plainText
    .split('\n')
    .map((item) => item.trim())
    .filter(Boolean);

  switch (target) {
    case 'paragraph':
      return createParagraphBlock(plainText, block.id);
    case 'heading-1':
      return { id: block.id, type: 'heading', level: 1, text: plainText };
    case 'heading-2':
      return { id: block.id, type: 'heading', level: 2, text: plainText };
    case 'heading-3':
      return { id: block.id, type: 'heading', level: 3, text: plainText };
    case 'blockquote':
      return { id: block.id, type: 'blockquote', text: plainText };
    case 'bulleted-list':
      return {
        id: block.id,
        type: 'bulleted-list',
        items: listItems.length > 0 ? listItems : [''],
      };
    case 'numbered-list':
      return {
        id: block.id,
        type: 'numbered-list',
        items: listItems.length > 0 ? listItems : [''],
      };
    case 'task-list':
      return {
        id: block.id,
        type: 'task-list',
        items: (listItems.length > 0 ? listItems : ['']).map((item) => ({
          checked: false,
          text: item,
        })),
      };
    case 'code-block':
      return { id: block.id, type: 'code-block', code: plainText };
    case 'table':
      return block.type === 'table'
        ? block
        : createTableBlock(createDefaultTableMarkdown(plainText), block.id);
    case 'divider':
      return { id: block.id, type: 'divider' };
  }
};

export const ensureBlocksNotEmpty = (blocks: MarkdownBlock[]): MarkdownBlock[] =>
  blocks.length > 0 ? blocks : [createParagraphBlock('')];

export const cloneBlockWithId = (block: MarkdownBlock, id: string): MarkdownBlock => ({ ...block, id });
