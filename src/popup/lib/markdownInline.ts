export type InlineFormat = 'bold' | 'italic' | 'code' | 'strikethrough' | 'link';

export interface TextSelectionRange {
  start: number;
  end: number;
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

const normalizeSelection = (value: string, selection: TextSelectionRange): TextSelectionRange => {
  const start = clamp(selection.start, 0, value.length);
  const end = clamp(selection.end, start, value.length);
  return { start, end };
};

const wrapSelection = (
  value: string,
  selection: TextSelectionRange,
  prefix: string,
  suffix = prefix
): { value: string; selection: TextSelectionRange } => {
  const { start, end } = normalizeSelection(value, selection);
  const selected = value.slice(start, end);
  const next = `${value.slice(0, start)}${prefix}${selected}${suffix}${value.slice(end)}`;
  const cursorStart = start + prefix.length;
  return {
    value: next,
    selection: {
      start: cursorStart,
      end: cursorStart + selected.length,
    },
  };
};

export const applyInlineMarkdownFormat = (
  value: string,
  selection: TextSelectionRange,
  format: InlineFormat,
  url?: string
): { value: string; selection: TextSelectionRange } => {
  switch (format) {
    case 'bold':
      return wrapSelection(value, selection, '**');
    case 'italic':
      return wrapSelection(value, selection, '*');
    case 'code':
      return wrapSelection(value, selection, '`');
    case 'strikethrough':
      return wrapSelection(value, selection, '~~');
    case 'link': {
      const { start, end } = normalizeSelection(value, selection);
      const selected = value.slice(start, end) || '链接文本';
      const href = (url ?? 'https://').trim() || 'https://';
      const replacement = `[${selected}](${href})`;
      const next = `${value.slice(0, start)}${replacement}${value.slice(end)}`;
      return {
        value: next,
        selection: {
          start: start + 1,
          end: start + 1 + selected.length,
        },
      };
    }
  }
};
