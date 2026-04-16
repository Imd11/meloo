import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import TurndownService from 'turndown';
import { renderMarkdownPreviewHtml } from './MarkdownPreview';
import { useI18n, type LanguageCode } from '../i18n';
import { useAutoHideScrollbar } from '../hooks/useAutoHideScrollbar';
import {
  cloneBlockWithId,
  ensureBlocksNotEmpty,
  isStandaloneImageHtml,
  parseMarkdownToBlocks,
  serializeBlockToMarkdown,
  serializeBlocksToMarkdown,
  transformBlockType,
  type MarkdownBlock,
} from '../lib/markdownBlocks';

interface VisualMarkdownEditorProps {
  content: string;
  onChange: (value: string) => void;
  onRegisterInsertTextHandler?: (handler: ((text: string) => void) | null) => void;
  placeholder?: string;
}

type TurnIntoAction =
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
  | 'divider';

type InlineAction = 'bold' | 'italic' | 'code' | 'link' | 'strikethrough';
type TableAction = 'add-row' | 'add-column' | 'delete-row' | 'delete-column';

interface TurnIntoOption {
  value: TurnIntoAction;
  aliases: string[];
}

interface ResolvedTurnIntoOption extends TurnIntoOption {
  label: string;
}

interface MenuState {
  blockId: string;
  top: number;
  left: number;
  maxHeight: number;
}

interface InlineBubbleState {
  top: number;
  left: number;
}

interface SlashState {
  blockId: string;
  query: string;
  top: number;
  left: number;
  selectedIndex: number;
}

interface PendingFocusTarget {
  blockId: string;
  placement: 'start' | 'end';
  listItemIndex?: number;
  listItemTextOffset?: number;
  textOffset?: number;
  tableRowIndex?: number;
  tableColumnIndex?: number;
}

interface EditorHistoryEntry {
  blocks: MarkdownBlock[];
  focus: PendingFocusTarget | null;
}

const TURN_INTO_OPTIONS: TurnIntoOption[] = [
  { value: 'paragraph', aliases: ['text', 'p'] },
  { value: 'heading-1', aliases: ['h1', 'heading1'] },
  { value: 'heading-2', aliases: ['h2', 'heading2'] },
  { value: 'heading-3', aliases: ['h3', 'heading3'] },
  { value: 'blockquote', aliases: ['quote', 'blockquote'] },
  { value: 'bulleted-list', aliases: ['bulleted', 'bullet', 'ul', 'list'] },
  { value: 'numbered-list', aliases: ['numbered', 'ordered', 'ol'] },
  { value: 'task-list', aliases: ['todo', 'task', 'checklist'] },
  { value: 'code-block', aliases: ['code', 'codeblock'] },
  { value: 'table', aliases: ['table', 'grid'] },
  { value: 'divider', aliases: ['divider', 'hr', 'line'] },
];

const TURN_INTO_LABELS: Record<LanguageCode, Record<TurnIntoAction, string>> = {
  en: {
    paragraph: 'Text',
    'heading-1': 'Heading 1',
    'heading-2': 'Heading 2',
    'heading-3': 'Heading 3',
    blockquote: 'Quote',
    'bulleted-list': 'Bulleted list',
    'numbered-list': 'Numbered list',
    'task-list': 'To-do list',
    'code-block': 'Code block',
    table: 'Table',
    divider: 'Divider',
  },
  'zh-Hans': {
    paragraph: '正文',
    'heading-1': '一级标题',
    'heading-2': '二级标题',
    'heading-3': '三级标题',
    blockquote: '引用',
    'bulleted-list': '无序列表',
    'numbered-list': '有序列表',
    'task-list': '待办列表',
    'code-block': '代码块',
    table: '表格',
    divider: '分隔线',
  },
  hi: {
    paragraph: 'पाठ',
    'heading-1': 'शीर्षक 1',
    'heading-2': 'शीर्षक 2',
    'heading-3': 'शीर्षक 3',
    blockquote: 'उद्धरण',
    'bulleted-list': 'बुलेट सूची',
    'numbered-list': 'क्रमांकित सूची',
    'task-list': 'टू-डू सूची',
    'code-block': 'कोड ब्लॉक',
    table: 'तालिका',
    divider: 'विभाजक',
  },
  es: {
    paragraph: 'Texto',
    'heading-1': 'Encabezado 1',
    'heading-2': 'Encabezado 2',
    'heading-3': 'Encabezado 3',
    blockquote: 'Cita',
    'bulleted-list': 'Lista con viñetas',
    'numbered-list': 'Lista numerada',
    'task-list': 'Lista de tareas',
    'code-block': 'Bloque de código',
    table: 'Tabla',
    divider: 'Divisor',
  },
  ar: {
    paragraph: 'نص',
    'heading-1': 'عنوان 1',
    'heading-2': 'عنوان 2',
    'heading-3': 'عنوان 3',
    blockquote: 'اقتباس',
    'bulleted-list': 'قائمة نقطية',
    'numbered-list': 'قائمة رقمية',
    'task-list': 'قائمة مهام',
    'code-block': 'كتلة كود',
    table: 'جدول',
    divider: 'فاصل',
  },
  fr: {
    paragraph: 'Texte',
    'heading-1': 'Titre 1',
    'heading-2': 'Titre 2',
    'heading-3': 'Titre 3',
    blockquote: 'Citation',
    'bulleted-list': 'Liste à puces',
    'numbered-list': 'Liste numérotée',
    'task-list': 'Liste de tâches',
    'code-block': 'Bloc de code',
    table: 'Tableau',
    divider: 'Séparateur',
  },
  bn: {
    paragraph: 'টেক্সট',
    'heading-1': 'শিরোনাম ১',
    'heading-2': 'শিরোনাম ২',
    'heading-3': 'শিরোনাম ৩',
    blockquote: 'উদ্ধৃতি',
    'bulleted-list': 'বুলেট তালিকা',
    'numbered-list': 'সংখ্যাযুক্ত তালিকা',
    'task-list': 'টু-ডু তালিকা',
    'code-block': 'কোড ব্লক',
    table: 'টেবিল',
    divider: 'বিভাজক',
  },
  'pt-BR': {
    paragraph: 'Texto',
    'heading-1': 'Título 1',
    'heading-2': 'Título 2',
    'heading-3': 'Título 3',
    blockquote: 'Citação',
    'bulleted-list': 'Lista com marcadores',
    'numbered-list': 'Lista numerada',
    'task-list': 'Lista de tarefas',
    'code-block': 'Bloco de código',
    table: 'Tabela',
    divider: 'Divisor',
  },
  ru: {
    paragraph: 'Текст',
    'heading-1': 'Заголовок 1',
    'heading-2': 'Заголовок 2',
    'heading-3': 'Заголовок 3',
    blockquote: 'Цитата',
    'bulleted-list': 'Маркированный список',
    'numbered-list': 'Нумерованный список',
    'task-list': 'Список задач',
    'code-block': 'Блок кода',
    table: 'Таблица',
    divider: 'Разделитель',
  },
  ja: {
    paragraph: 'テキスト',
    'heading-1': '見出し 1',
    'heading-2': '見出し 2',
    'heading-3': '見出し 3',
    blockquote: '引用',
    'bulleted-list': '箇条書きリスト',
    'numbered-list': '番号付きリスト',
    'task-list': 'ToDo リスト',
    'code-block': 'コードブロック',
    table: 'テーブル',
    divider: '区切り線',
  },
};

const TURN_INTO_MENU_TITLES: Record<LanguageCode, string> = {
  en: 'Turn into',
  'zh-Hans': '转换为',
  hi: 'इसमें बदलें',
  es: 'Convertir en',
  ar: 'تحويل إلى',
  fr: 'Transformer en',
  bn: 'এতে রূপান্তর করুন',
  'pt-BR': 'Converter em',
  ru: 'Преобразовать в',
  ja: '変換先',
};

const getTurnIntoLabel = (locale: LanguageCode, value: TurnIntoAction): string =>
  TURN_INTO_LABELS[locale]?.[value] ?? TURN_INTO_LABELS.en[value];

const getTurnIntoMenuTitle = (locale: LanguageCode): string =>
  TURN_INTO_MENU_TITLES[locale] ?? TURN_INTO_MENU_TITLES.en;

const INLINE_BUBBLE_ACTIONS: Array<{ label: string; value: InlineAction }> = [
  { label: 'B', value: 'bold' },
  { label: 'I', value: 'italic' },
  { label: '</>', value: 'code' },
  { label: 'Link', value: 'link' },
  { label: 'S', value: 'strikethrough' },
];

const LOCAL_FILE_PATH_REGEXP =
  /^(?:file:\/\/|\/Users\/|\/Volumes\/|\/private\/|\/home\/|\/mnt\/|[A-Za-z]:[\\/])/i;

const TABLE_ALIGNMENT_TOKENS: Record<'left' | 'center' | 'right', string> = {
  left: ':---',
  center: ':---:',
  right: '---:',
};

const collapseTableCellMarkdown = (value: string): string =>
  value
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('<br>')
    .replace(/\|/g, '\\|');

const getTableCellAlignment = (cell: HTMLTableCellElement | undefined): 'left' | 'center' | 'right' | null => {
  if (!cell) return null;

  const align = cell.getAttribute('align')?.trim().toLowerCase();
  if (align === 'left' || align === 'center' || align === 'right') {
    return align;
  }

  const inlineAlignment = cell.style.textAlign.trim().toLowerCase();
  if (inlineAlignment === 'left' || inlineAlignment === 'center' || inlineAlignment === 'right') {
    return inlineAlignment;
  }

  return null;
};

interface TableCellContext {
  table: HTMLTableElement;
  row: HTMLTableRowElement;
  cell: HTMLTableCellElement;
  rowIndex: number;
  columnIndex: number;
  rowCount: number;
  columnCount: number;
  isHeaderRow: boolean;
}

const getTableRows = (table: HTMLTableElement): HTMLTableRowElement[] =>
  Array.from(table.rows).filter((row) => row.closest('table') === table);

const getTableColumnCount = (rows: readonly HTMLTableRowElement[]): number =>
  Math.max(1, ...rows.map((row) => row.cells.length));

const buildTableCellContext = (
  table: HTMLTableElement,
  row: HTMLTableRowElement,
  cell: HTMLTableCellElement
): TableCellContext | null => {
  const rows = getTableRows(table);
  const rowIndex = rows.indexOf(row);
  const columnIndex = Array.from(row.cells).indexOf(cell);

  if (rowIndex < 0 || columnIndex < 0) {
    return null;
  }

  return {
    table,
    row,
    cell,
    rowIndex,
    columnIndex,
    rowCount: rows.length,
    columnCount: getTableColumnCount(rows),
    isHeaderRow: row.parentElement?.tagName === 'THEAD',
  };
};

const getTableCellContext = (root: HTMLElement): TableCellContext | null => {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;

  const cell = (
    selection.anchorNode instanceof HTMLElement
      ? selection.anchorNode
      : selection.anchorNode?.parentElement
  )?.closest('th, td');

  if (!(cell instanceof HTMLTableCellElement) || !root.contains(cell)) {
    return null;
  }

  const row = cell.closest('tr');
  const table = cell.closest('table');
  if (!(row instanceof HTMLTableRowElement) || !(table instanceof HTMLTableElement) || !root.contains(table)) {
    return null;
  }

  return buildTableCellContext(table, row, cell);
};

const getFallbackTableCellContext = (root: HTMLElement): TableCellContext | null => {
  const table = root.querySelector('table');
  if (!(table instanceof HTMLTableElement)) return null;

  const rows = getTableRows(table);
  const row = rows.find((candidate) => candidate.cells.length > 0);
  const cell = row?.cells[0];

  return row && cell instanceof HTMLTableCellElement ? buildTableCellContext(table, row, cell) : null;
};

const distanceToRectAxis = (value: number, start: number, end: number): number => {
  if (value < start) return start - value;
  if (value > end) return value - end;
  return 0;
};

const getNearestTableCellFocusTarget = (
  root: HTMLElement,
  clientX: number,
  clientY: number
): { context: TableCellContext; placement: 'start' | 'end' } | null => {
  const table = root.querySelector('table');
  if (!(table instanceof HTMLTableElement)) return null;

  const rows = getTableRows(table);
  if (rows.length === 0) return null;

  let targetRow: HTMLTableRowElement | null = null;
  let bestRowDistance = Number.POSITIVE_INFINITY;

  rows.forEach((row) => {
    const rect = row.getBoundingClientRect();
    const distance = distanceToRectAxis(clientY, rect.top, rect.bottom);
    if (distance < bestRowDistance) {
      bestRowDistance = distance;
      targetRow = row;
    }
  });

  if (!targetRow) return null;

  const cells = Array.from(targetRow.cells).filter(
    (cell): cell is HTMLTableCellElement => cell instanceof HTMLTableCellElement
  );
  if (cells.length === 0) return null;

  let targetCell: HTMLTableCellElement | null = null;
  let bestCellDistance = Number.POSITIVE_INFINITY;

  cells.forEach((cell) => {
    const rect = cell.getBoundingClientRect();
    const distance = distanceToRectAxis(clientX, rect.left, rect.right);
    if (distance < bestCellDistance) {
      bestCellDistance = distance;
      targetCell = cell;
    }
  });

  if (!targetCell) return null;

  const context = buildTableCellContext(table, targetRow, targetCell);
  if (!context) return null;

  const cellRect = targetCell.getBoundingClientRect();
  return {
    context,
    placement: clientX <= cellRect.left + cellRect.width / 2 ? 'start' : 'end',
  };
};

const serializeTableElementToMarkdown = (
  table: HTMLTableElement,
  service: TurndownService
): string => {
  const rows = Array.from(table.rows).filter((row) => row.closest('table') === table);
  if (rows.length === 0) return '';

  const headerRow =
    Array.from(table.tHead?.rows ?? []).find((row) => row.closest('table') === table) ?? rows[0];
  const bodyRows = rows.filter((row) => row !== headerRow);
  const rowCells = rows.map((row) => Array.from(row.cells));
  const columnCount = Math.max(...rowCells.map((cells) => cells.length));

  const serializeRow = (row: HTMLTableRowElement): string[] => {
    const serialized = Array.from(row.cells).map((cell) =>
      collapseTableCellMarkdown(service.turndown(cell.innerHTML).trim())
    );
    while (serialized.length < columnCount) {
      serialized.push('');
    }
    return serialized;
  };

  const headerCells = serializeRow(headerRow);
  const headerSourceCells = Array.from(headerRow.cells);
  const dividerCells = Array.from({ length: columnCount }, (_value, index) => {
    const alignment = getTableCellAlignment(headerSourceCells[index]);
    return alignment ? TABLE_ALIGNMENT_TOKENS[alignment] : '---';
  });
  const bodyLines = bodyRows.map((row) => `| ${serializeRow(row).join(' | ')} |`);

  return [
    `| ${headerCells.join(' | ')} |`,
    `| ${dividerCells.join(' | ')} |`,
    ...bodyLines,
  ].join('\n');
};

const configureTurndownService = (service: TurndownService): TurndownService => {
  service.addRule('preserve-local-image-html', {
    filter: (node) => {
      if (!(node instanceof HTMLElement) || node.tagName !== 'IMG') return false;
      const source = node.getAttribute('src') ?? '';
      return node.hasAttribute('style') || LOCAL_FILE_PATH_REGEXP.test(source);
    },
    replacement: (_content, node) => (node instanceof HTMLElement ? node.outerHTML : ''),
  });

  service.addRule('table-to-gfm', {
    filter: (node) => node instanceof HTMLTableElement,
    replacement: (_content, node) => {
      if (!(node instanceof HTMLTableElement)) return '';
      const markdown = serializeTableElementToMarkdown(node, service);
      return markdown ? `\n\n${markdown}\n\n` : '';
    },
  });

  return service;
};

const syncTurndown = configureTurndownService(new TurndownService({
  headingStyle: 'atx',
  bulletListMarker: '-',
  codeBlockStyle: 'fenced',
}));

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

const BLOCK_PLACEHOLDER = '输入正文，或者输入 / 调出块命令';
const FLOATING_MENU_MARGIN = 12;
const FLOATING_MENU_MAX_HEIGHT = 420;
const INLINE_BUBBLE_SHOW_DELAY_MS = 50;
const MAX_UNDO_ENTRIES = 100;

const clonePendingFocusTarget = (value: PendingFocusTarget | null): PendingFocusTarget | null =>
  value ? { ...value } : null;

const cloneMarkdownBlock = (block: MarkdownBlock): MarkdownBlock => {
  switch (block.type) {
    case 'paragraph':
    case 'blockquote':
      return { ...block };
    case 'heading':
      return { ...block };
    case 'bulleted-list':
    case 'numbered-list':
      return { ...block, items: [...block.items] };
    case 'task-list':
      return {
        ...block,
        items: block.items.map((item) => ({ ...item })),
      };
    case 'code-block':
      return { ...block };
    case 'divider':
      return { ...block };
    case 'table':
    case 'raw-markdown':
      return { ...block };
  }
};

const cloneBlocksSnapshot = (blocks: readonly MarkdownBlock[]): MarkdownBlock[] =>
  blocks.map(cloneMarkdownBlock);

const getHandleTop = (block: MarkdownBlock): number => {
  switch (block.type) {
    case 'divider':
      return 3;
    case 'heading':
      return 5;
    case 'code-block':
    case 'table':
    case 'raw-markdown':
      return 10;
    default:
      return 3;
  }
};

const copyTextToClipboard = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();

    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      document.body.removeChild(textarea);
    }
  }
};

const createEditorBlockId = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `block-${Math.random().toString(36).slice(2, 11)}`;

const isTextEditableBlock = (
  block: MarkdownBlock
): block is Extract<MarkdownBlock, { type: 'paragraph' | 'heading' | 'blockquote' | 'code-block' | 'raw-markdown' }> =>
  block.type === 'paragraph' ||
  block.type === 'heading' ||
  block.type === 'blockquote' ||
  block.type === 'code-block' ||
  block.type === 'raw-markdown';

const getTextEditableValue = (block: Extract<MarkdownBlock, { type: 'paragraph' | 'heading' | 'blockquote' | 'code-block' | 'raw-markdown' }>): string => {
  switch (block.type) {
    case 'paragraph':
    case 'heading':
    case 'blockquote':
      return block.text;
    case 'code-block':
      return block.code;
    case 'raw-markdown':
      return block.raw;
  }
};

const setTextEditableValue = (
  block: Extract<MarkdownBlock, { type: 'paragraph' | 'heading' | 'blockquote' | 'code-block' | 'raw-markdown' }>,
  value: string
): MarkdownBlock => {
  switch (block.type) {
    case 'paragraph':
      return { ...block, text: value };
    case 'heading':
      return { ...block, text: value };
    case 'blockquote':
      return { ...block, text: value };
    case 'code-block':
      return { ...block, code: value };
    case 'raw-markdown':
      return { ...block, raw: value };
  }
};

const isHeadingMarkerOnlyText = (value: string): boolean => /^#{1,6}\s*$/.test(value.trimEnd());

const isListLikeBlock = (
  block: MarkdownBlock
): block is Extract<MarkdownBlock, { type: 'bulleted-list' | 'numbered-list' | 'task-list' }> =>
  block.type === 'bulleted-list' || block.type === 'numbered-list' || block.type === 'task-list';

const isNodeConnectedToDocument = (node: Node | null | undefined): boolean => {
  if (!node) return false;
  return node.isConnected && !!node.ownerDocument?.contains(node);
};

const replaceSelectionRangeSafely = (range: Range): boolean => {
  const selection = window.getSelection();
  if (!selection) return false;

  if (
    !isNodeConnectedToDocument(range.startContainer) ||
    !isNodeConnectedToDocument(range.endContainer)
  ) {
    return false;
  }

  try {
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  } catch {
    return false;
  }
};

const getSelectionOffsetsWithin = (
  root: HTMLElement
): { start: number; end: number; collapsed: boolean } | null => {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;

  let range: Range;
  try {
    range = selection.getRangeAt(0);
  } catch {
    return null;
  }

  if (
    !isNodeConnectedToDocument(range.startContainer) ||
    !isNodeConnectedToDocument(range.endContainer)
  ) {
    return null;
  }

  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;

  const measureOffset = (container: Node, offset: number): number => {
    const measuringRange = document.createRange();
    measuringRange.selectNodeContents(root);
    measuringRange.setEnd(container, offset);
    return measuringRange.toString().length;
  };

  return {
    start: measureOffset(range.startContainer, range.startOffset),
    end: measureOffset(range.endContainer, range.endOffset),
    collapsed: selection.isCollapsed,
  };
};

const focusBlockBoundary = (node: HTMLElement, placement: 'start' | 'end'): void => {
  if (!isNodeConnectedToDocument(node)) return;
  const selection = window.getSelection();
  if (!selection) return;

  const range = document.createRange();
  range.selectNodeContents(node);
  range.collapse(placement === 'start');
  if (!replaceSelectionRangeSafely(range)) return;
  const host = node.closest('[contenteditable="true"]');
  if (host instanceof HTMLElement) {
    host.focus();
  }
};

const focusListItem = (
  node: HTMLElement,
  itemIndex: number,
  placement: 'start' | 'end',
  textOffset?: number
): void => {
  if (!isNodeConnectedToDocument(node)) return;
  const items = Array.from(node.querySelectorAll('li'));
  const item = items[itemIndex] as HTMLElement | undefined;
  if (!item) {
    focusBlockBoundary(node, placement);
    return;
  }

  const selection = window.getSelection();
  if (!selection) return;

  const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT, {
    acceptNode(textNode) {
      return textNode.textContent && textNode.textContent.length > 0
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_SKIP;
    },
  });

  const textNodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    textNodes.push(current as Text);
    current = walker.nextNode();
  }

  const range = document.createRange();
  if (textNodes.length > 0 && typeof textOffset === 'number') {
    let remaining = Math.max(0, textOffset);
    let targetNode = textNodes[textNodes.length - 1];
    let targetOffset = targetNode.textContent?.length ?? 0;

    for (const textNode of textNodes) {
      const length = textNode.textContent?.length ?? 0;
      if (remaining <= length) {
        targetNode = textNode;
        targetOffset = remaining;
        break;
      }
      remaining -= length;
    }

    range.setStart(targetNode, targetOffset);
    range.collapse(true);
  } else if (textNodes.length > 0) {
    const target = placement === 'start' ? textNodes[0] : textNodes[textNodes.length - 1];
    range.setStart(target, placement === 'start' ? 0 : target.textContent?.length ?? 0);
    range.collapse(true);
  } else {
    range.selectNodeContents(item);
    range.collapse(placement === 'start');
  }

  if (!replaceSelectionRangeSafely(range)) return;
  const host = node.closest('[contenteditable="true"]');
  if (host instanceof HTMLElement) {
    host.focus();
  }
};

const focusTextOffset = (node: HTMLElement, offset: number): void => {
  if (!isNodeConnectedToDocument(node)) return;
  const selection = window.getSelection();
  if (!selection) return;

  const range = document.createRange();
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, null);
  let remaining = Math.max(0, offset);
  let current = walker.nextNode();
  let lastTextNode: Text | null = null;

  while (current) {
    const textNode = current as Text;
    const length = textNode.textContent?.length ?? 0;
    lastTextNode = textNode;

    if (remaining <= length) {
      range.setStart(textNode, remaining);
      range.collapse(true);
      if (!replaceSelectionRangeSafely(range)) return;
      const host = node.closest('[contenteditable="true"]');
      if (host instanceof HTMLElement) {
        host.focus();
      }
      return;
    }

    remaining -= length;
    current = walker.nextNode();
  }

  if (lastTextNode) {
    range.setStart(lastTextNode, lastTextNode.textContent?.length ?? 0);
    range.collapse(true);
    if (!replaceSelectionRangeSafely(range)) return;
  } else {
    focusBlockBoundary(node, 'end');
    return;
  }

  const host = node.closest('[contenteditable="true"]');
  if (host instanceof HTMLElement) {
    host.focus();
  }
};

const focusTableCell = (
  root: HTMLElement,
  rowIndex: number,
  columnIndex: number,
  placement: 'start' | 'end',
  textOffset?: number
): void => {
  const table = root.querySelector('table');
  if (!(table instanceof HTMLTableElement)) {
    focusBlockBoundary(root, placement);
    return;
  }

  const rows = getTableRows(table);
  const row = rows[Math.min(Math.max(rowIndex, 0), rows.length - 1)];
  if (!row) {
    focusBlockBoundary(root, placement);
    return;
  }

  const cells = Array.from(row.cells);
  const cell = cells[Math.min(Math.max(columnIndex, 0), cells.length - 1)];
  if (!(cell instanceof HTMLTableCellElement)) {
    focusBlockBoundary(root, placement);
    return;
  }

  const selection = window.getSelection();
  if (!selection) return;

  const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT, {
    acceptNode(textNode) {
      return textNode.textContent && textNode.textContent.length > 0
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_SKIP;
    },
  });

  const textNodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    textNodes.push(current as Text);
    current = walker.nextNode();
  }

  const range = document.createRange();
  if (textNodes.length > 0 && typeof textOffset === 'number') {
    let remaining = Math.max(0, textOffset);
    let targetNode = textNodes[textNodes.length - 1];
    let targetOffset = targetNode.textContent?.length ?? 0;

    for (const textNode of textNodes) {
      const length = textNode.textContent?.length ?? 0;
      if (remaining <= length) {
        targetNode = textNode;
        targetOffset = remaining;
        break;
      }
      remaining -= length;
    }

    range.setStart(targetNode, targetOffset);
    range.collapse(true);
  } else if (textNodes.length > 0) {
    const target = placement === 'start' ? textNodes[0] : textNodes[textNodes.length - 1];
    range.setStart(target, placement === 'start' ? 0 : target.textContent?.length ?? 0);
    range.collapse(true);
  } else {
    range.selectNodeContents(cell);
    range.collapse(placement === 'start');
  }

  if (!replaceSelectionRangeSafely(range)) return;
  const host = root.closest('[contenteditable="true"]');
  if (host instanceof HTMLElement) {
    host.focus();
  }
};

const getDirectChildWithinRoot = (root: HTMLElement, node: Node): Node | null => {
  let current: Node | null = node;
  while (current && current.parentNode !== root) {
    current = current.parentNode;
  }
  return current?.parentNode === root ? current : null;
};

const getTableEdgeFocusTarget = (
  root: HTMLElement,
  placement: 'start' | 'end'
): { context: TableCellContext; placement: 'start' | 'end' } | null => {
  const table = root.querySelector('table');
  if (!(table instanceof HTMLTableElement)) return null;

  const rows = getTableRows(table);
  const row = placement === 'start' ? rows[0] : rows[rows.length - 1];
  if (!(row instanceof HTMLTableRowElement)) return null;

  const cells = Array.from(row.cells).filter(
    (cell): cell is HTMLTableCellElement => cell instanceof HTMLTableCellElement
  );
  const cell = placement === 'start' ? cells[0] : cells[cells.length - 1];
  if (!(cell instanceof HTMLTableCellElement)) return null;

  const context = buildTableCellContext(table, row, cell);
  return context ? { context, placement } : null;
};

const getTableGapSelectionPlacement = (root: HTMLElement): 'start' | 'end' | null => {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;

  const anchorNode = selection.anchorNode;
  if (!anchorNode || !root.contains(anchorNode)) return null;

  const anchorElement = anchorNode instanceof HTMLElement ? anchorNode : anchorNode.parentElement;
  if (anchorElement?.closest('th, td')) {
    return null;
  }

  const table = root.querySelector('table');
  if (!(table instanceof HTMLTableElement)) return null;

  const children = Array.from(root.childNodes);
  const tableIndex = children.indexOf(table);
  if (tableIndex < 0) return null;

  if (anchorNode === root) {
    return selection.anchorOffset <= tableIndex ? 'start' : 'end';
  }

  const directChild = getDirectChildWithinRoot(root, anchorNode);
  if (!directChild) return null;

  if (directChild === table) {
    return 'start';
  }

  const directIndex = children.indexOf(directChild);
  if (directIndex < 0) return null;
  return directIndex < tableIndex ? 'start' : 'end';
};

const getSelectionReferencePoint = (
  root: HTMLElement
): { clientX: number; clientY: number } | null => {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return null;

  let range: Range;
  try {
    range = selection.getRangeAt(0);
  } catch {
    return null;
  }

  if (!root.contains(range.startContainer)) return null;

  const rect =
    range.getClientRects()[0] ??
    ((): DOMRect | null => {
      const boundingRect = range.getBoundingClientRect();
      return boundingRect.width || boundingRect.height ? boundingRect : null;
    })();

  if (!rect) return null;

  return {
    clientX: rect.left + rect.width / 2,
    clientY: rect.top + rect.height / 2,
  };
};

const normalizeTableGapSelection = (
  root: HTMLElement,
  pointer?: { clientX: number; clientY: number }
): boolean => {
  if (getTableCellContext(root)) return false;

  const pointerTarget =
    pointer
      ? getNearestTableCellFocusTarget(root, pointer.clientX, pointer.clientY)
      : (() => {
          const selectionPoint = getSelectionReferencePoint(root);
          return selectionPoint
            ? getNearestTableCellFocusTarget(root, selectionPoint.clientX, selectionPoint.clientY)
            : null;
        })();
  const selectionPlacement = getTableGapSelectionPlacement(root);
  const fallbackTarget = selectionPlacement
    ? getTableEdgeFocusTarget(root, selectionPlacement)
    : null;
  const target = pointerTarget ?? fallbackTarget;

  if (!target) return false;

  focusTableCell(
    root,
    target.context.rowIndex,
    target.context.columnIndex,
    target.placement
  );
  return true;
};

const getRenderedTableElement = (root: HTMLElement): HTMLTableElement | null => {
  const table = root.querySelector('table');
  return table instanceof HTMLTableElement ? table : null;
};

const isPointBelowRenderedTable = (
  root: HTMLElement,
  clientY: number
): boolean => {
  const table = getRenderedTableElement(root);
  if (!table) return false;

  return clientY > table.getBoundingClientRect().bottom;
};

const createEmptyTableCell = (tagName: 'th' | 'td'): HTMLTableCellElement => {
  const cell = document.createElement(tagName);
  cell.textContent = '';
  return cell;
};

const getOrCreateTableBody = (table: HTMLTableElement): HTMLTableSectionElement => {
  const existingBody = Array.from(table.tBodies).find((section) => section.closest('table') === table);
  if (existingBody) return existingBody;

  const body = document.createElement('tbody');
  table.appendChild(body);
  return body;
};

const insertPlainTextAtSelection = (text: string): void => {
  const normalized = text.replace(/\r\n?/g, '\n');
  if (typeof document.execCommand === 'function') {
    const inserted = document.execCommand('insertText', false, normalized);
    if (inserted) {
      return;
    }
  }

  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return;

  let range: Range;
  try {
    range = selection.getRangeAt(0);
  } catch {
    return;
  }

  if (
    !isNodeConnectedToDocument(range.startContainer) ||
    !isNodeConnectedToDocument(range.endContainer)
  ) {
    return;
  }

  range.deleteContents();
  const textNode = document.createTextNode(normalized);
  try {
    range.insertNode(textNode);
    range.setStartAfter(textNode);
    range.collapse(true);
    replaceSelectionRangeSafely(range);
  } catch {
    return;
  }
};

const looksLikeMarkdownPaste = (text: string): boolean => {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return false;

  return (
    /^#{1,6}\s+/m.test(normalized) ||
    /^>\s+/m.test(normalized) ||
    /^[-*+]\s+/.test(normalized) ||
    /^\d+\.\s+/.test(normalized) ||
    /^[-*+]\s+\[( |x|X)\]\s+/m.test(normalized) ||
    /^.*\|.*\n\s*:?-{3,}:?(?:\s*\|\s*:?-{3,}:?)+\s*$/m.test(normalized) ||
    /^(```|~~~)/m.test(normalized) ||
    /^\s*(-{3,}|\*{3,}|_{3,})\s*$/m.test(normalized) ||
    normalized.includes('\n\n')
  );
};

const syncEditableNodeWithBlock = (node: HTMLElement, block: MarkdownBlock): void => {
  if (block.type === 'raw-markdown') {
    if (isStandaloneImageHtml(block.raw)) {
      const nextHtml = renderMarkdownPreviewHtml(block.raw);
      if (node.innerHTML !== nextHtml) {
        node.innerHTML = nextHtml;
      }
      return;
    }
    const nextText = block.raw;
    if (node.textContent !== nextText) {
      node.textContent = nextText;
    }
    return;
  }

  const nextHtml = renderMarkdownPreviewHtml(serializeBlockToMarkdown(block));
  if (node.innerHTML !== nextHtml) {
    node.innerHTML = nextHtml;
  }
};

const doesEditableNodeMatchBlock = (
  node: HTMLElement,
  block: MarkdownBlock,
  blockMarkdown: string
): boolean => {
  if (block.type === 'raw-markdown') {
    if (isStandaloneImageHtml(block.raw)) {
      return node.querySelector('img') !== null;
    }
    return (node.textContent ?? '') === block.raw;
  }

  try {
    return syncTurndown.turndown(node.innerHTML).trim() === blockMarkdown.trim();
  } catch {
    return false;
  }
};

const getListItemContext = (
  root: HTMLElement
): { itemIndex: number; offset: number; collapsed: boolean; text: string } | null => {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;

  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;

  const li = (range.startContainer instanceof HTMLElement
    ? range.startContainer
    : range.startContainer.parentElement)?.closest('li');

  if (!(li instanceof HTMLElement) || !root.contains(li)) return null;

  const items = Array.from(root.querySelectorAll('li'));
  const itemIndex = items.indexOf(li);
  if (itemIndex < 0) return null;

  const offsets = getSelectionOffsetsWithin(li);
  if (!offsets) return null;

  return {
    itemIndex,
    offset: offsets.start,
    collapsed: offsets.collapsed,
    text: (li.textContent ?? '').trim(),
  };
};

const slugify = (value: string): string => value.toLowerCase().replace(/\s+/g, '-');

const getBlockIdFromNode = (node: Node | null): string | null => {
  if (!node) return null;
  const element = (node instanceof HTMLElement ? node : node.parentElement)?.closest('[data-block-id]');
  return element instanceof HTMLElement ? element.dataset.blockId ?? null : null;
};

const getSelectedBlockIdsWithinRoot = (root: HTMLElement): string[] => {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return [];

  let range: Range;
  try {
    range = selection.getRangeAt(0);
  } catch {
    return [];
  }
  const blockIds: string[] = [];

  Array.from(root.children).forEach((child) => {
    if (!(child instanceof HTMLElement)) return;
    const blockId = child.dataset.blockId;
    if (!blockId) return;

    try {
      if (range.intersectsNode(child)) {
        blockIds.push(blockId);
      }
    } catch {
      // ignore invalid intersections
    }
  });

  return blockIds;
};

const getSelectionRangeWithinRoot = (root: HTMLElement): Range | null => {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;

  let range: Range;
  try {
    range = selection.getRangeAt(0);
  } catch {
    return null;
  }

  if (
    !isNodeConnectedToDocument(range.startContainer) ||
    !isNodeConnectedToDocument(range.endContainer)
  ) {
    return null;
  }

  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) {
    return null;
  }

  return range;
};

const getNodePathWithinRoot = (root: Node, node: Node): number[] | null => {
  const path: number[] = [];
  let current: Node | null = node;

  while (current && current !== root) {
    const parent = current.parentNode;
    if (!parent) return null;
    const index = Array.prototype.indexOf.call(parent.childNodes, current);
    if (index < 0) return null;
    path.unshift(index);
    current = parent;
  }

  return current === root ? path : null;
};

const getNodeByPathWithinRoot = (root: Node, path: number[]): Node | null => {
  let current: Node | null = root;

  for (const index of path) {
    current = current?.childNodes[index] ?? null;
    if (!current) return null;
  }

  return current;
};

const cloneRangeWithinRoot = (
  sourceRoot: HTMLElement,
  targetRoot: HTMLElement,
  sourceRange: Range
): Range | null => {
  const startPath = getNodePathWithinRoot(sourceRoot, sourceRange.startContainer);
  const endPath = getNodePathWithinRoot(sourceRoot, sourceRange.endContainer);
  if (!startPath || !endPath) return null;

  const startNode = getNodeByPathWithinRoot(targetRoot, startPath);
  const endNode = getNodeByPathWithinRoot(targetRoot, endPath);
  if (!startNode || !endNode) return null;

  try {
    const range = document.createRange();
    range.setStart(startNode, sourceRange.startOffset);
    range.setEnd(endNode, sourceRange.endOffset);
    return range;
  } catch {
    return null;
  }
};

const getPointOffsetWithinRoot = (root: HTMLElement, container: Node, offset: number): number | null => {
  if (container !== root && !root.contains(container)) return null;

  try {
    const range = document.createRange();
    range.selectNodeContents(root);
    range.setEnd(container, offset);
    return range.toString().length;
  } catch {
    return null;
  }
};

const focusSelectionEditableHost = (fallbackNode?: HTMLElement | null): void => {
  const selection = window.getSelection();
  const host =
    (selection?.anchorNode instanceof HTMLElement
      ? selection.anchorNode
      : selection?.anchorNode?.parentElement
    )?.closest('[contenteditable="true"]') ??
    fallbackNode?.closest('[contenteditable="true"]') ??
    fallbackNode;

  if (host instanceof HTMLElement) {
    host.focus();
  }
};

const filterSlashOptions = (query: string, options: ResolvedTurnIntoOption[]): ResolvedTurnIntoOption[] => {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return options;

  return options.filter((option) => {
    const label = option.label.toLowerCase();
    const value = slugify(option.value);
    return label.includes(normalized) || value.includes(normalized) || option.aliases.some((alias) => alias.includes(normalized));
  });
};

const markdownOffsetFromPlainTextOffset = (source: string, plainOffset: number): number => {
  if (plainOffset <= 0) return 0;

  let sourceIndex = 0;
  let visibleCount = 0;

  const consumeVisibleText = (text: string): boolean => {
    let index = 0;
    while (index < text.length) {
      if (visibleCount >= plainOffset) return true;
      const codePoint = text.codePointAt(index);
      if (codePoint == null) break;
      index += codePoint > 0xffff ? 2 : 1;
      visibleCount += 1;
    }
    return visibleCount >= plainOffset;
  };

  while (sourceIndex < source.length) {
    if (visibleCount >= plainOffset) return sourceIndex;

    if (source[sourceIndex] === '\\' && sourceIndex + 1 < source.length) {
      sourceIndex += 1;
      if (consumeVisibleText(source[sourceIndex])) {
        return sourceIndex + 1;
      }
      sourceIndex += 1;
      continue;
    }

    if (source.startsWith('![', sourceIndex) || source[sourceIndex] === '[') {
      const imagePrefix = source.startsWith('![', sourceIndex);
      const labelStart = sourceIndex + (imagePrefix ? 2 : 1);
      const labelEnd = source.indexOf(']', labelStart);
      if (labelEnd > -1 && source[labelEnd + 1] === '(') {
        const urlEnd = source.indexOf(')', labelEnd + 2);
        if (urlEnd > -1) {
          const label = source.slice(labelStart, labelEnd);
          if (consumeVisibleText(label)) {
            const needed = plainOffset - (visibleCount - [...label].length);
            let consumed = 0;
            for (let index = 0; index < label.length; ) {
              const codePoint = label.codePointAt(index);
              if (codePoint == null) break;
              const step = codePoint > 0xffff ? 2 : 1;
              consumed += 1;
              if (consumed >= needed) {
                return labelStart + index + step;
              }
              index += step;
            }
          }
          sourceIndex = urlEnd + 1;
          continue;
        }
      }
    }

    if (
      source.startsWith('**', sourceIndex) ||
      source.startsWith('__', sourceIndex) ||
      source.startsWith('~~', sourceIndex)
    ) {
      sourceIndex += 2;
      continue;
    }

    if (source[sourceIndex] === '*' || source[sourceIndex] === '_' || source[sourceIndex] === '`') {
      sourceIndex += 1;
      continue;
    }

    const codePoint = source.codePointAt(sourceIndex);
    if (codePoint == null) break;
    const step = codePoint > 0xffff ? 2 : 1;
    sourceIndex += step;
    visibleCount += 1;
  }

  return source.length;
};

const createBlockFromCommand = (block: MarkdownBlock, command: TurnIntoAction): MarkdownBlock => {
  const transformed = transformBlockType(block, command);
  switch (command) {
    case 'bulleted-list':
      return transformed.type === 'bulleted-list' ? { ...transformed, items: [''] } : transformed;
    case 'numbered-list':
      return transformed.type === 'numbered-list' ? { ...transformed, items: [''] } : transformed;
    case 'task-list':
      return transformed.type === 'task-list'
        ? { ...transformed, items: [{ checked: false, text: '' }] }
        : transformed;
    case 'code-block':
      return transformed.type === 'code-block' ? { ...transformed, code: '' } : transformed;
    case 'table':
      return transformed;
    case 'divider':
      return transformed;
    default:
      return 'text' in transformed ? { ...transformed, text: '' } : transformed;
  }
};

const getTurnIntoActionForBlock = (block: MarkdownBlock | null | undefined): TurnIntoAction | null => {
  if (!block) return null;

  switch (block.type) {
    case 'paragraph':
      return 'paragraph';
    case 'heading':
      if (block.level === 1) return 'heading-1';
      if (block.level === 2) return 'heading-2';
      if (block.level === 3) return 'heading-3';
      return null;
    case 'blockquote':
      return 'blockquote';
    case 'bulleted-list':
      return 'bulleted-list';
    case 'numbered-list':
      return 'numbered-list';
    case 'task-list':
      return 'task-list';
    case 'code-block':
      return 'code-block';
    case 'table':
      return 'table';
    case 'divider':
      return 'divider';
    case 'raw-markdown':
      return null;
  }
};

interface EditableBlockProps {
  block: MarkdownBlock;
  placeholder?: string;
  showPlaceholder: boolean;
  isEditing: boolean;
  shouldForceSync: boolean;
  handleVisible: boolean;
  handleHighlighted: boolean;
  isActive: boolean;
  onHandleMouseDown: (blockId: string) => void;
  onHandleClick: (blockId: string, rect: DOMRect) => void;
  onForcedSyncComplete: (blockId: string) => void;
  onHoverChange: (blockId: string | null) => void;
  onTableAction: (blockId: string, action: TableAction) => void;
  onInsertParagraphAfter: (blockId: string) => void;
  registerRef: (blockId: string, node: HTMLDivElement | null) => void;
}

const EditableBlock: React.FC<EditableBlockProps> = ({
  block,
  placeholder,
  showPlaceholder,
  isEditing,
  shouldForceSync,
  handleVisible,
  handleHighlighted,
  isActive,
  onHandleMouseDown,
  onHandleClick,
  onForcedSyncComplete,
  onHoverChange,
  onTableAction,
  onInsertParagraphAfter,
  registerRef,
}) => {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const copyResetTimerRef = useRef<number | null>(null);
  const handledTableGapPointerRef = useRef<'normalize' | 'insert-after' | null>(null);
  const [isHandleHovered, setIsHandleHovered] = useState(false);
  const [isCodeBlockHovered, setIsCodeBlockHovered] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const blockMarkdown = useMemo(() => serializeBlockToMarkdown(block), [block]);
  const rendersRawImagePreview = block.type === 'raw-markdown' && isStandaloneImageHtml(block.raw);
  const showTableQuickAddControls = block.type === 'table' && (isEditing || isActive);
  const tableBottomGutter = block.type === 'table' ? 20 : 0;
  const blockHtml = useMemo(() => {
    if (block.type === 'raw-markdown' && !rendersRawImagePreview) {
      return '';
    }
    return renderMarkdownPreviewHtml(blockMarkdown);
  }, [block.type, blockMarkdown, rendersRawImagePreview]);

  useEffect(() => {
    const node = contentRef.current;
    if (!node) return;
    const selection = window.getSelection();
    if (
      !shouldForceSync &&
      selection &&
      selection.rangeCount > 0 &&
      (node.contains(selection.anchorNode) || node.contains(selection.focusNode)) &&
      doesEditableNodeMatchBlock(node, block, blockMarkdown)
    ) {
      return;
    }

    if (block.type === 'raw-markdown' && !rendersRawImagePreview) {
      const nextText = block.raw;
      if (node.textContent !== nextText) {
        node.textContent = nextText;
      }
      if (shouldForceSync) {
        onForcedSyncComplete(block.id);
      }
      return;
    }

    if (node.innerHTML !== blockHtml) {
      node.innerHTML = blockHtml;
    }
    if (shouldForceSync) {
      onForcedSyncComplete(block.id);
    }
  }, [block.type, blockHtml, block, blockMarkdown, shouldForceSync, onForcedSyncComplete, rendersRawImagePreview]);

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
      }
    };
  }, []);

  const emptyBlock =
    (block.type === 'paragraph' && block.text.trim().length === 0) ||
    (block.type === 'heading' && block.text.trim().length === 0) ||
    (block.type === 'blockquote' && block.text.trim().length === 0) ||
    (block.type === 'bulleted-list' && block.items.every((item) => item.trim().length === 0)) ||
    (block.type === 'numbered-list' && block.items.every((item) => item.trim().length === 0)) ||
    (block.type === 'task-list' && block.items.every((item) => item.text.trim().length === 0)) ||
    (block.type === 'code-block' && block.code.trim().length === 0);

  const handleTablePointerDown = (event: React.MouseEvent<HTMLDivElement>): void => {
    if (block.type !== 'table') return;
    const root = contentRef.current;
    if (!root) return;

    const target = event.target as HTMLElement | null;
    if (target?.closest('th, td')) return;

    event.preventDefault();
    event.stopPropagation();
    if (isPointBelowRenderedTable(root, event.clientY)) {
      handledTableGapPointerRef.current = 'insert-after';
      onInsertParagraphAfter(block.id);
      return;
    }
    handledTableGapPointerRef.current = 'normalize';
    normalizeTableGapSelection(root, { clientX: event.clientX, clientY: event.clientY });
  };

  const handleTableClick = (event: React.MouseEvent<HTMLDivElement>): void => {
    if (block.type !== 'table') return;
    if (handledTableGapPointerRef.current) {
      handledTableGapPointerRef.current = null;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const root = contentRef.current;
    if (!root) return;

    const target = event.target as HTMLElement | null;
    if (target?.closest('th, td')) return;

    event.preventDefault();
    normalizeTableGapSelection(root, { clientX: event.clientX, clientY: event.clientY });
  };

  return (
    <div
      data-block-id={block.id}
      onMouseEnter={() => onHoverChange(block.id)}
      onMouseLeave={() => onHoverChange(null)}
      style={{
        position: 'relative',
        paddingLeft: 26,
        paddingRight: 26,
        marginBottom: 1,
        paddingBottom: tableBottomGutter,
        minHeight: block.type === 'divider' ? 18 : 26,
      }}
    >
      <button
        type="button"
        aria-label="Block actions"
        data-md-handle="true"
        contentEditable={false}
        onMouseDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onHandleMouseDown(block.id);
        }}
        onMouseEnter={() => setIsHandleHovered(true)}
        onMouseLeave={() => setIsHandleHovered(false)}
        onClick={(event) => {
          event.stopPropagation();
          const rect = event.currentTarget.getBoundingClientRect();
          onHandleClick(block.id, rect);
        }}
        style={{
          position: 'absolute',
          left: 0,
          top: getHandleTop(block),
          width: 20,
          height: 24,
          border: 'none',
          borderRadius: 8,
          background: handleHighlighted || isHandleHovered ? 'var(--c-elevated)' : 'transparent',
          color: handleHighlighted || isHandleHovered ? 'var(--c-fg)' : 'var(--c-fg-subtle)',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          opacity: handleVisible ? 0.74 : 0,
          pointerEvents: handleVisible ? 'auto' : 'none',
          transition: 'opacity .14s ease, background .14s ease, color .14s ease',
        }}
      >
        <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor">
          <circle cx="2" cy="3" r="1.2" />
          <circle cx="8" cy="3" r="1.2" />
          <circle cx="2" cy="8" r="1.2" />
          <circle cx="8" cy="8" r="1.2" />
          <circle cx="2" cy="13" r="1.2" />
          <circle cx="8" cy="13" r="1.2" />
        </svg>
      </button>

      {block.type === 'divider' ? (
        <div
          style={{
            padding: '12px 0',
            borderRadius: 12,
            background: isActive ? 'var(--c-elevated)' : 'transparent',
            transition: 'background .12s ease-out',
          }}
        >
          <div
            style={{
              borderTop: '1px solid var(--c-border)',
            }}
          />
        </div>
      ) : (
        <div
          onMouseEnter={() => {
            if (block.type === 'code-block') setIsCodeBlockHovered(true);
          }}
          onMouseLeave={() => {
            if (block.type === 'code-block') setIsCodeBlockHovered(false);
          }}
          style={{
            position: 'relative',
            borderRadius: 12,
            background: isActive ? 'var(--c-elevated)' : 'transparent',
            transition: 'background .12s ease-out',
          }}
        >
          {showPlaceholder && emptyBlock && !isEditing && (
            <div
              contentEditable={false}
              style={{
                position: 'absolute',
                top: block.type === 'code-block' ? 14 : 10,
                left: block.type === 'code-block' ? 14 : 12,
                color: 'var(--c-fg-subtle)',
                fontSize: 14,
                pointerEvents: 'none',
                zIndex: 0,
              }}
            >
              {placeholder}
            </div>
          )}

          {block.type === 'code-block' && (
            <button
              type="button"
              aria-label="复制代码"
              contentEditable={false}
              onMouseDown={(event) => {
                event.preventDefault();
                event.stopPropagation();
              }}
              onClick={async (event) => {
                event.preventDefault();
                event.stopPropagation();

                if (copyResetTimerRef.current !== null) {
                  window.clearTimeout(copyResetTimerRef.current);
                }

                const ok = await copyTextToClipboard(block.code);
                setCopyState(ok ? 'copied' : 'failed');
                copyResetTimerRef.current = window.setTimeout(() => {
                  setCopyState('idle');
                  copyResetTimerRef.current = null;
                }, 1400);
              }}
              style={{
                position: 'absolute',
                top: 8,
                right: 8,
                zIndex: 3,
                display: 'grid',
                placeItems: 'center',
                width: 32,
                height: 32,
                border: 'none',
                borderRadius: 8,
                background: 'transparent',
                color:
                  copyState === 'copied'
                    ? 'var(--c-accent-fg)'
                    : copyState === 'failed'
                      ? 'var(--c-danger)'
                      : 'var(--c-fg-muted)',
                cursor: 'pointer',
                opacity: isCodeBlockHovered || copyState !== 'idle' ? 1 : 0,
                pointerEvents: isCodeBlockHovered || copyState !== 'idle' ? 'auto' : 'none',
                transform: isCodeBlockHovered || copyState !== 'idle' ? 'translateY(0)' : 'translateY(-2px)',
                transition: 'opacity .15s ease, transform .15s ease, color .15s ease',
              }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                {copyState === 'copied' ? (
                  <path d="M20 6 9 17l-5-5" />
                ) : (
                  <>
                    <rect x="9" y="9" width="11" height="11" rx="2" />
                    <path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3" />
                  </>
                )}
              </svg>
            </button>
          )}

          {showTableQuickAddControls && (
            <>
              <button
                type="button"
                aria-label="在当前列右侧插入一列"
                title="在当前列右侧插入一列"
                contentEditable={false}
                onMouseDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                }}
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  onTableAction(block.id, 'add-column');
                }}
                style={{
                  position: 'absolute',
                  top: '50%',
                  right: -28,
                  zIndex: 3,
                  display: 'grid',
                  placeItems: 'center',
                  width: 28,
                  height: 28,
                  border: '1px solid var(--c-border-subtle)',
                  borderRadius: 9,
                  background: 'color-mix(in srgb, var(--c-surface) 94%, transparent)',
                  color: 'var(--c-fg)',
                  boxShadow: '0 8px 18px rgba(15, 23, 42, 0.12)',
                  cursor: 'pointer',
                  transform: 'translateY(-50%)',
                }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 5v14" />
                  <path d="M5 12h14" />
                </svg>
              </button>

              <button
                type="button"
                aria-label="在当前行下方插入一行"
                title="在当前行下方插入一行"
                contentEditable={false}
                onMouseDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                }}
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  onTableAction(block.id, 'add-row');
                }}
                style={{
                  position: 'absolute',
                  left: '50%',
                  bottom: -24,
                  zIndex: 3,
                  display: 'grid',
                  placeItems: 'center',
                  width: 28,
                  height: 28,
                  border: '1px solid var(--c-border-subtle)',
                  borderRadius: 9,
                  background: 'color-mix(in srgb, var(--c-surface) 94%, transparent)',
                  color: 'var(--c-fg)',
                  boxShadow: '0 8px 18px rgba(15, 23, 42, 0.12)',
                  cursor: 'pointer',
                  transform: 'translateX(-50%)',
                }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 5v14" />
                  <path d="M5 12h14" />
                </svg>
              </button>
            </>
          )}

          <div
            ref={(node) => {
              contentRef.current = node;
              registerRef(block.id, node);
            }}
            onMouseDown={handleTablePointerDown}
            onClick={handleTableClick}
            className={block.type === 'raw-markdown' && !rendersRawImagePreview ? '' : 'cs-md'}
            data-block-id={block.id}
            data-block-content="true"
            style={{
              minHeight:
                block.type === 'code-block' || (block.type === 'raw-markdown' && !rendersRawImagePreview)
                  ? 96
                  : 26,
              padding:
                block.type === 'code-block' || (block.type === 'raw-markdown' && !rendersRawImagePreview)
                  ? '14px'
                  : '2px 12px',
              outline: 'none',
              borderRadius: 10,
              border:
                block.type === 'raw-markdown' && !rendersRawImagePreview
                  ? '1px dashed var(--c-warning)'
                  : '1px solid transparent',
              background:
                block.type === 'raw-markdown' && !rendersRawImagePreview
                  ? 'color-mix(in srgb, var(--c-warning) 10%, transparent)'
                  : 'transparent',
              overflow: 'visible',
              whiteSpace: block.type === 'raw-markdown' && !rendersRawImagePreview ? 'pre-wrap' : undefined,
              caretColor: isActive ? 'transparent' : undefined,
              fontFamily:
                block.type === 'code-block' || (block.type === 'raw-markdown' && !rendersRawImagePreview)
                  ? "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace"
                  : undefined,
            }}
          />
          {block.type === 'raw-markdown' && !rendersRawImagePreview && (
            <div
              contentEditable={false}
              style={{
                marginTop: 4,
                paddingLeft: 12,
                fontSize: 11,
                color: 'var(--c-warning)',
              }}
            >
              当前块保留为原始 Markdown，请在源码模式中进行复杂调整。
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const VisualMarkdownEditor: React.FC<VisualMarkdownEditorProps> = ({
  content,
  onChange,
  onRegisterInsertTextHandler,
  placeholder = BLOCK_PLACEHOLDER,
}) => {
  const { locale } = useI18n();
  const turndown = useMemo(
    () =>
      configureTurndownService(
        new TurndownService({
      headingStyle: 'atx',
      bulletListMarker: '-',
      codeBlockStyle: 'fenced',
        })
      ),
    []
  );

  const rootRef = useRef<HTMLDivElement | null>(null);
  const blockRefs = useRef(new Map<string, HTMLDivElement>());
  const lastSelectionRangeRef = useRef<Range | null>(null);
  const lastSerializedRef = useRef(content);
  const undoStackRef = useRef<EditorHistoryEntry[]>([]);
  const redoStackRef = useRef<EditorHistoryEntry[]>([]);
  const selectionInProgressRef = useRef(false);
  const inlineBubbleMouseSelectionRef = useRef(false);
  const inlineBubbleShowTimerRef = useRef<number | null>(null);
  const forceSyncBlockIdsRef = useRef<Set<string>>(new Set());
  const shouldSyncRootFromNextInputRef = useRef(false);
  const isComposingRef = useRef(false);
  const menuScroll = useAutoHideScrollbar();
  const [blocks, setBlocks] = useState<MarkdownBlock[]>(() => ensureBlocksNotEmpty(parseMarkdownToBlocks(content)));
  const blocksRef = useRef(blocks);
  const [forceSyncVersion, setForceSyncVersion] = useState(0);
  const [hoveredBlockId, setHoveredBlockId] = useState<string | null>(null);
  const [hoveredTurnInto, setHoveredTurnInto] = useState<TurnIntoAction | null>(null);
  const [pendingMenuBlockId, setPendingMenuBlockId] = useState<string | null>(null);
  const [pendingFocus, setPendingFocus] = useState<PendingFocusTarget | null>(null);
  const [activeEditingBlockId, setActiveEditingBlockId] = useState<string | null>(null);
  const [menuState, setMenuState] = useState<MenuState | null>(null);
  const [menuVisible, setMenuVisible] = useState(false);
  const [inlineBubble, setInlineBubble] = useState<InlineBubbleState | null>(null);
  const [inlineBubbleVisible, setInlineBubbleVisible] = useState(false);
  const [isPointerSelecting, setIsPointerSelecting] = useState(false);
  const [slashState, setSlashState] = useState<SlashState | null>(null);
  const turnIntoOptions = useMemo<ResolvedTurnIntoOption[]>(
    () =>
      TURN_INTO_OPTIONS.map((option) => ({
        ...option,
        label: getTurnIntoLabel(locale, option.value),
      })),
    [locale]
  );
  const currentTurnInto = menuState
    ? getTurnIntoActionForBlock(blocks.find((block) => block.id === menuState.blockId))
    : null;

  useEffect(() => {
    blocksRef.current = blocks;
  }, [blocks]);

  useEffect(() => {
    if (content === lastSerializedRef.current) return;
    const nextBlocks = ensureBlocksNotEmpty(parseMarkdownToBlocks(content));
    lastSerializedRef.current = content;
    blocksRef.current = nextBlocks;
    resetHistoryState(nextBlocks);
    forceSyncBlockIdsRef.current = new Set(nextBlocks.map((block) => block.id));
    setBlocks(nextBlocks);
    setForceSyncVersion((value) => value + 1);
    setPendingFocus(null);
    setActiveEditingBlockId(null);
    setSlashState(null);
    setMenuState(null);
  }, [content, resetHistoryState]);

  useEffect(() => {
    if (!menuState) {
      setMenuVisible(false);
      return;
    }

    setMenuVisible(false);
    const raf = window.requestAnimationFrame(() => setMenuVisible(true));
    return () => window.cancelAnimationFrame(raf);
  }, [menuState]);

  useLayoutEffect(() => {
    if (!pendingFocus) return;
    const node = blockRefs.current.get(pendingFocus.blockId);
    const block = blocksRef.current.find((item) => item.id === pendingFocus.blockId);
    if (node && block && isNodeConnectedToDocument(node)) {
      syncEditableNodeWithBlock(node, block);
      if (typeof pendingFocus.listItemIndex === 'number') {
        focusListItem(
          node,
          pendingFocus.listItemIndex,
          pendingFocus.placement,
          pendingFocus.listItemTextOffset
        );
      } else if (
        typeof pendingFocus.tableRowIndex === 'number' &&
        typeof pendingFocus.tableColumnIndex === 'number'
      ) {
        focusTableCell(
          node,
          pendingFocus.tableRowIndex,
          pendingFocus.tableColumnIndex,
          pendingFocus.placement,
          pendingFocus.textOffset
        );
      } else if (typeof pendingFocus.textOffset === 'number') {
        focusTextOffset(node, pendingFocus.textOffset);
      } else {
        focusBlockBoundary(node, pendingFocus.placement);
      }
    }
    setPendingFocus(null);
  }, [blocks, pendingFocus]);

  const commitBlocks = useCallback(
    (
      nextBlocks: MarkdownBlock[],
      options?: {
        historyMode?: 'record' | 'skip' | 'reset';
        focusSnapshot?: PendingFocusTarget | null;
      }
    ) => {
      const historyMode = options?.historyMode ?? 'record';
      const editorBlocks = ensureBlocksNotEmpty(nextBlocks);
      const nextMarkdown = serializeBlocksToMarkdown(editorBlocks);
      const currentMarkdown = lastSerializedRef.current;

      if (historyMode === 'record' && nextMarkdown !== currentMarkdown) {
        const entry: EditorHistoryEntry = {
          blocks: cloneBlocksSnapshot(blocksRef.current),
          focus: clonePendingFocusTarget(options?.focusSnapshot ?? getCurrentSelectionSnapshot()),
        };
        undoStackRef.current.push(entry);
        if (undoStackRef.current.length > MAX_UNDO_ENTRIES) {
          undoStackRef.current.shift();
        }
        redoStackRef.current = [];
      } else if (historyMode === 'reset') {
        resetHistoryState(editorBlocks);
      }

      blocksRef.current = editorBlocks;
      setBlocks(editorBlocks);
      lastSerializedRef.current = nextMarkdown;
      onChange(nextMarkdown);
    },
    [getCurrentSelectionSnapshot, onChange, resetHistoryState]
  );

  const applyHistoryEntry = useCallback(
    (entry: EditorHistoryEntry) => {
      forceSyncBlockIdsRef.current = new Set(entry.blocks.map((block) => block.id));
      setForceSyncVersion((value) => value + 1);
      setMenuState(null);
      setPendingMenuBlockId(null);
      setSlashState(null);
      setInlineBubble(null);
      setInlineBubbleVisible(false);
      commitBlocks(cloneBlocksSnapshot(entry.blocks), { historyMode: 'skip' });
      setPendingFocus(clonePendingFocusTarget(entry.focus));
      setActiveEditingBlockId(entry.focus?.blockId ?? null);
    },
    [commitBlocks]
  );

  const performUndo = useCallback((): boolean => {
    const previous = undoStackRef.current.pop();
    if (!previous) return false;

    redoStackRef.current.push({
      blocks: cloneBlocksSnapshot(blocksRef.current),
      focus: clonePendingFocusTarget(getCurrentSelectionSnapshot()),
    });
    if (redoStackRef.current.length > MAX_UNDO_ENTRIES) {
      redoStackRef.current.shift();
    }

    applyHistoryEntry(previous);
    return true;
  }, [applyHistoryEntry, getCurrentSelectionSnapshot]);

  const performRedo = useCallback((): boolean => {
    const next = redoStackRef.current.pop();
    if (!next) return false;

    undoStackRef.current.push({
      blocks: cloneBlocksSnapshot(blocksRef.current),
      focus: clonePendingFocusTarget(getCurrentSelectionSnapshot()),
    });
    if (undoStackRef.current.length > MAX_UNDO_ENTRIES) {
      undoStackRef.current.shift();
    }

    applyHistoryEntry(next);
    return true;
  }, [applyHistoryEntry, getCurrentSelectionSnapshot]);

  const requestForcedBlockSync = useCallback((blockIds: string[]) => {
    let changed = false;
    blockIds.forEach((blockId) => {
      if (!forceSyncBlockIdsRef.current.has(blockId)) {
        forceSyncBlockIdsRef.current.add(blockId);
        changed = true;
      }
    });
    if (changed) {
      setForceSyncVersion((value) => value + 1);
    }
  }, []);

  const handleForcedSyncComplete = useCallback((blockId: string) => {
    if (!forceSyncBlockIdsRef.current.delete(blockId)) return;
    setForceSyncVersion((value) => value + 1);
  }, []);

  const hideInlineBubble = useCallback(() => {
    if (inlineBubbleShowTimerRef.current != null) {
      window.clearTimeout(inlineBubbleShowTimerRef.current);
      inlineBubbleShowTimerRef.current = null;
    }
    setInlineBubbleVisible(false);
    setInlineBubble(null);
  }, []);

  const getInlineBubbleFromSelection = useCallback((): InlineBubbleState | null => {
    const selection = document.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0 || !rootRef.current) {
      return null;
    }

    const selectedBlockIds = getSelectedBlockIdsWithinRoot(rootRef.current);
    if (selectedBlockIds.length === 0) {
      return null;
    }

    const range = selection.getRangeAt(0);
    if (!rootRef.current.contains(range.commonAncestorContainer)) {
      return null;
    }

    const rect = range.getBoundingClientRect();
    if (!rect.width && !rect.height) {
      return null;
    }

    return {
      top: rect.top - 46,
      left: rect.left + rect.width / 2,
    };
  }, []);

  const scheduleInlineBubbleFromSelection = useCallback(
    (delay = INLINE_BUBBLE_SHOW_DELAY_MS): void => {
      if (inlineBubbleShowTimerRef.current != null) {
        window.clearTimeout(inlineBubbleShowTimerRef.current);
      }

      setInlineBubbleVisible(false);
      inlineBubbleShowTimerRef.current = window.setTimeout(() => {
        inlineBubbleShowTimerRef.current = null;
        const nextBubble = getInlineBubbleFromSelection();
        setInlineBubble(nextBubble);
        if (!nextBubble) return;
        window.requestAnimationFrame(() => {
          setInlineBubbleVisible(true);
        });
      }, delay);
    },
    [getInlineBubbleFromSelection]
  );

  const updateActiveEditingBlockFromSelection = useCallback(() => {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || !rootRef.current) {
      setActiveEditingBlockId(null);
      return;
    }

    const anchorNode = selection.anchorNode;
    if (!anchorNode || !rootRef.current.contains(anchorNode)) {
      setActiveEditingBlockId(null);
      return;
    }

    setActiveEditingBlockId(getBlockIdFromNode(anchorNode));
  }, []);

  const normalizeActiveTableGapSelection = useCallback((): boolean => {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || !rootRef.current) {
      return false;
    }

    const anchorNode = selection.anchorNode;
    const focusNode = selection.focusNode;
    if (
      !anchorNode ||
      !focusNode ||
      !rootRef.current.contains(anchorNode) ||
      !rootRef.current.contains(focusNode)
    ) {
      return false;
    }

    const blockId =
      getBlockIdFromNode(anchorNode) ??
      getBlockIdFromNode(focusNode);
    if (!blockId) return false;

    const block = blocksRef.current.find((item) => item.id === blockId);
    const node = blockRefs.current.get(blockId);
    if (!block || block.type !== 'table' || !node) {
      return false;
    }

    if (!node.contains(anchorNode) && !node.contains(focusNode)) {
      return false;
    }

    return normalizeTableGapSelection(node);
  }, []);

  function getCurrentSelectionSnapshot(): PendingFocusTarget | null {
    const root = rootRef.current;
    if (!root) return null;

    const selection = window.getSelection();
    const blockId =
      getBlockIdFromNode(selection?.anchorNode ?? null) ??
      activeEditingBlockId ??
      blocksRef.current[blocksRef.current.length - 1]?.id ??
      null;

    if (!blockId) return null;

    const block = blocksRef.current.find((item) => item.id === blockId);
    const node = blockRefs.current.get(blockId);
    if (!block || !node) {
      return { blockId, placement: 'end' };
    }

    if (isListLikeBlock(block)) {
      const context = getListItemContext(node);
      if (context) {
        return {
          blockId,
          placement: 'start',
          listItemIndex: context.itemIndex,
          listItemTextOffset: context.offset,
        };
      }
    }

    if (block.type === 'table') {
      const context = getTableCellContext(node) ?? getFallbackTableCellContext(node);
      if (context) {
        const offsets = getSelectionOffsetsWithin(context.cell);
        return {
          blockId,
          placement: offsets && offsets.start <= 0 ? 'start' : 'end',
          textOffset: offsets?.start,
          tableRowIndex: context.rowIndex,
          tableColumnIndex: context.columnIndex,
        };
      }
    }

    const offsets = getSelectionOffsetsWithin(node);
    if (offsets) {
      return {
        blockId,
        placement: offsets.start <= 0 ? 'start' : 'end',
        textOffset: offsets.start,
      };
    }

    return { blockId, placement: 'end' };
  }

  function resetHistoryState(baseBlocks: MarkdownBlock[]): void {
    void baseBlocks;
    undoStackRef.current = [];
    redoStackRef.current = [];
  }

  const replaceBlockWithBlocks = useCallback(
    (blockId: string, replacement: MarkdownBlock[]) => {
      const nextBlocks: MarkdownBlock[] = [];
      blocksRef.current.forEach((block) => {
        if (block.id !== blockId) {
          nextBlocks.push(block);
          return;
        }
        if (replacement.length === 1) {
          nextBlocks.push(cloneBlockWithId(replacement[0], blockId));
          return;
        }
        nextBlocks.push(...replacement);
      });
      commitBlocks(nextBlocks);
    },
    [commitBlocks]
  );

  const updateBlocksAndFocus = useCallback(
    (nextBlocks: MarkdownBlock[], focusTarget: PendingFocusTarget | null) => {
      commitBlocks(nextBlocks);
      if (focusTarget) {
        setPendingFocus(focusTarget);
      }
    },
    [commitBlocks]
  );

  const insertParagraphAfterBlock = useCallback((blockId: string) => {
    const index = blocksRef.current.findIndex((block) => block.id === blockId);
    if (index < 0) return false;

    const nextBlock: MarkdownBlock = {
      id: createEditorBlockId(),
      type: 'paragraph',
      text: '',
    };
    const nextBlocks = [...blocksRef.current];
    nextBlocks.splice(index + 1, 0, nextBlock);
    updateBlocksAndFocus(nextBlocks, { blockId: nextBlock.id, placement: 'start' });
    setActiveEditingBlockId(nextBlock.id);
    return true;
  }, [updateBlocksAndFocus]);

  const handleRootPointerDownCapture = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    const root = rootRef.current;
    if (!root) return;

    const target = event.target as HTMLElement | null;
    if (
      target?.closest('[data-md-floating]') ||
      target?.closest('[data-md-handle="true"]')
    ) {
      return;
    }

    if (target && getBlockIdFromNode(target)) {
      return;
    }

    const lastBlock = blocksRef.current[blocksRef.current.length - 1];
    if (!lastBlock || lastBlock.type !== 'table') {
      return;
    }

    const lastNode = blockRefs.current.get(lastBlock.id);
    if (!lastNode || !isPointBelowRenderedTable(lastNode, event.clientY)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    insertParagraphAfterBlock(lastBlock.id);
  }, [insertParagraphAfterBlock]);

  const syncBlockFromDom = useCallback(
    (blockId: string) => {
      const node = blockRefs.current.get(blockId);
      if (!node) return;

      const currentBlock = blocksRef.current.find((block) => block.id === blockId);
      if (!currentBlock) return;

      if (currentBlock.type === 'raw-markdown') {
        if (isStandaloneImageHtml(currentBlock.raw)) {
          if (node.querySelector('img')) {
            replaceBlockWithBlocks(blockId, [currentBlock]);
            return;
          }
          replaceBlockWithBlocks(blockId, [cloneBlockWithId(parseMarkdownToBlocks('')[0], blockId)]);
          return;
        }
        replaceBlockWithBlocks(blockId, [{ ...currentBlock, raw: node.textContent ?? '' }]);
        return;
      }

      const markdown = turndown.turndown(node.innerHTML).trim();
      const parsed = parseMarkdownToBlocks(markdown);
      if (!markdown.trim()) {
        replaceBlockWithBlocks(blockId, [cloneBlockWithId(parseMarkdownToBlocks('')[0], blockId)]);
        return;
      }
      replaceBlockWithBlocks(blockId, parsed);
    },
    [replaceBlockWithBlocks, turndown]
  );

  const handleTableAction = useCallback(
    (blockId: string, action: TableAction) => {
      const node = blockRefs.current.get(blockId);
      const currentBlock = blocksRef.current.find((block) => block.id === blockId);
      if (!node || !currentBlock || currentBlock.type !== 'table') return;

      const context = getTableCellContext(node) ?? getFallbackTableCellContext(node);
      if (!context) return;

      let focusTarget: PendingFocusTarget | null = null;

      switch (action) {
        case 'add-row': {
          const section =
            context.isHeaderRow
              ? getOrCreateTableBody(context.table)
              : context.row.parentElement instanceof HTMLTableSectionElement
                ? context.row.parentElement
                : getOrCreateTableBody(context.table);
          const newRow = document.createElement('tr');
          for (let index = 0; index < context.columnCount; index += 1) {
            newRow.appendChild(createEmptyTableCell('td'));
          }

          if (context.isHeaderRow) {
            section.insertBefore(newRow, section.firstChild);
          } else {
            context.row.insertAdjacentElement('afterend', newRow);
          }

          focusTarget = {
            blockId,
            placement: 'start',
            tableRowIndex: context.rowIndex + 1,
            tableColumnIndex: Math.min(context.columnIndex, context.columnCount - 1),
          };
          break;
        }
        case 'add-column': {
          getTableRows(context.table).forEach((row) => {
            const tagName = row.parentElement?.tagName === 'THEAD' ? 'th' : 'td';
            const newCell = createEmptyTableCell(tagName);
            const insertAfter = row.cells[Math.min(context.columnIndex, row.cells.length - 1)];

            if (insertAfter instanceof HTMLTableCellElement) {
              insertAfter.insertAdjacentElement('afterend', newCell);
            } else {
              row.appendChild(newCell);
            }
          });

          focusTarget = {
            blockId,
            placement: 'start',
            tableRowIndex: context.rowIndex,
            tableColumnIndex: context.columnIndex + 1,
          };
          break;
        }
        case 'delete-row': {
          if (context.isHeaderRow) return;
          context.row.remove();

          const rows = getTableRows(context.table);
          if (rows.length === 0) {
            focusTarget = { blockId, placement: 'start' };
          } else {
            focusTarget = {
              blockId,
              placement: 'start',
              tableRowIndex: Math.min(context.rowIndex, rows.length - 1),
              tableColumnIndex: Math.min(context.columnIndex, getTableColumnCount(rows) - 1),
            };
          }
          break;
        }
        case 'delete-column': {
          if (context.columnCount <= 1) return;

          getTableRows(context.table).forEach((row) => {
            const removeIndex = Math.min(context.columnIndex, row.cells.length - 1);
            row.cells.item(removeIndex)?.remove();
          });

          const rows = getTableRows(context.table);
          focusTarget = {
            blockId,
            placement: 'start',
            tableRowIndex: Math.min(context.rowIndex, rows.length - 1),
            tableColumnIndex: Math.max(0, Math.min(context.columnIndex, context.columnCount - 2)),
          };
          break;
        }
      }

      syncBlockFromDom(blockId);
      if (focusTarget) {
        setPendingFocus(focusTarget);
      }
    },
    [syncBlockFromDom]
  );

  const parseBlocksFromEditorRoot = useCallback(
    (root: HTMLElement): MarkdownBlock[] => {
      const nextBlocks: MarkdownBlock[] = [];

      const appendParsedBlocks = (
        markdown: string,
        preferredBlockId?: string | null
      ): void => {
        if (!markdown.trim()) return;
        const parsedBlocks = ensureBlocksNotEmpty(parseMarkdownToBlocks(markdown));
        parsedBlocks.forEach((block, index) => {
          nextBlocks.push(index === 0 && preferredBlockId ? cloneBlockWithId(block, preferredBlockId) : block);
        });
      };

      Array.from(root.childNodes).forEach((child) => {
        if (
          child instanceof HTMLElement &&
          child.dataset.blockId &&
          child.dataset.blockContent !== 'true'
        ) {
          const blockId = child.dataset.blockId;
          const currentBlock = blocksRef.current.find((block) => block.id === blockId);

          if (currentBlock?.type === 'divider') {
            nextBlocks.push(currentBlock);
            return;
          }

          const contentNode = child.querySelector('[data-block-content="true"]');
          if (!(contentNode instanceof HTMLElement)) {
            appendParsedBlocks((child.textContent ?? '').trim(), blockId);
            return;
          }

          if (currentBlock?.type === 'raw-markdown') {
            if (isStandaloneImageHtml(currentBlock.raw)) {
              if (contentNode.querySelector('img')) {
                nextBlocks.push(currentBlock);
              } else {
                nextBlocks.push(cloneBlockWithId(parseMarkdownToBlocks('')[0], blockId));
              }
              return;
            }
            nextBlocks.push({ ...(currentBlock ?? { id: blockId, type: 'raw-markdown', raw: '' }), raw: contentNode.textContent ?? '' });
            return;
          }

          const markdown = turndown.turndown(contentNode.innerHTML).trim();
          if (!markdown) {
            nextBlocks.push(cloneBlockWithId(parseMarkdownToBlocks('')[0], blockId));
            return;
          }

          appendParsedBlocks(markdown, blockId);
          return;
        }

        if (child.nodeType === Node.TEXT_NODE) {
          appendParsedBlocks((child.textContent ?? '').trim());
          return;
        }

        if (child instanceof HTMLElement) {
          if (child.tagName === 'BR') return;
          if (child.dataset.blockContent === 'true') {
            appendParsedBlocks(turndown.turndown(child.innerHTML).trim());
            return;
          }

          appendParsedBlocks(turndown.turndown(child.outerHTML).trim());
        }
      });

      return nextBlocks;
    },
    [turndown]
  );

  const syncEditorFromRootDom = useCallback(() => {
    const root = rootRef.current;
    if (!root) return false;

    const nextBlocks = parseBlocksFromEditorRoot(root);

    if (nextBlocks.length === 0) {
      const fallbackBlock: MarkdownBlock = {
        id: createEditorBlockId(),
        type: 'paragraph',
        text: root.textContent?.trim() ?? '',
      };
      updateBlocksAndFocus([fallbackBlock], { blockId: fallbackBlock.id, placement: 'start' });
      return true;
    }

    commitBlocks(nextBlocks);
    return true;
  }, [commitBlocks, parseBlocksFromEditorRoot, updateBlocksAndFocus]);

  const insertTextAtCursor = useCallback((text: string) => {
    if (!text) return;

    const root = rootRef.current;
    if (!root) return;

    root.focus();

    const selection = window.getSelection();
    if (!selection) return;

    selection.removeAllRanges();
    const savedRange = lastSelectionRangeRef.current;

    if (
      savedRange &&
      isNodeConnectedToDocument(savedRange.startContainer) &&
      isNodeConnectedToDocument(savedRange.endContainer) &&
      root.contains(savedRange.startContainer) &&
      root.contains(savedRange.endContainer)
    ) {
      selection.addRange(savedRange.cloneRange());
    } else {
      const lastBlock = blocksRef.current[blocksRef.current.length - 1];
      const lastNode = lastBlock ? blockRefs.current.get(lastBlock.id) : null;
      if (lastNode) {
        focusBlockBoundary(lastNode, 'end');
      }
    }

    insertPlainTextAtSelection(text);

    requestAnimationFrame(() => {
      syncEditorFromRootDom();
      updateActiveEditingBlockFromSelection();
      const nextSelection = window.getSelection();
      if (!nextSelection || nextSelection.rangeCount === 0) return;
      try {
        lastSelectionRangeRef.current = nextSelection.getRangeAt(0).cloneRange();
      } catch {
        lastSelectionRangeRef.current = null;
      }
    });
  }, [syncEditorFromRootDom, updateActiveEditingBlockFromSelection]);

  useEffect(() => {
    onRegisterInsertTextHandler?.(insertTextAtCursor);
    return () => onRegisterInsertTextHandler?.(null);
  }, [insertTextAtCursor, onRegisterInsertTextHandler]);

  const applyMultiBlockSelectionMutation = useCallback(
    (insertedText: string | null): boolean => {
      const root = rootRef.current;
      if (!root) return false;

      const sourceRange = getSelectionRangeWithinRoot(root);
      if (!sourceRange || sourceRange.collapsed) return false;

      const selectedBlockIds = getSelectedBlockIdsWithinRoot(root);
      if (selectedBlockIds.length <= 1) return false;

      const clonedRoot = root.cloneNode(true) as HTMLDivElement;
      const clonedRange = cloneRangeWithinRoot(root, clonedRoot, sourceRange);
      if (!clonedRange) return false;

      let focusTarget: PendingFocusTarget | null = null;

      try {
        clonedRange.deleteContents();

        if (insertedText && insertedText.length > 0) {
          const textNode = document.createTextNode(insertedText.replace(/\r\n?/g, '\n'));
          clonedRange.insertNode(textNode);
          clonedRange.setStartAfter(textNode);
          clonedRange.collapse(true);
        }

        const focusBlockId =
          getBlockIdFromNode(clonedRange.startContainer) ?? selectedBlockIds[0] ?? null;

        if (focusBlockId) {
          const focusWrapper = Array.from(clonedRoot.querySelectorAll<HTMLElement>('[data-block-id]')).find(
            (node) => node.dataset.blockId === focusBlockId
          );
          const focusContentNode =
            focusWrapper?.querySelector('[data-block-content="true"]') ?? focusWrapper ?? null;
          const textOffset =
            focusContentNode instanceof HTMLElement
              ? getPointOffsetWithinRoot(
                  focusContentNode,
                  clonedRange.startContainer,
                  clonedRange.startOffset
                )
              : null;

          focusTarget = {
            blockId: focusBlockId,
            placement: 'start',
            ...(typeof textOffset === 'number' ? { textOffset } : {}),
          };
        }
      } catch {
        return false;
      }

      const nextBlocks = parseBlocksFromEditorRoot(clonedRoot);
      if (nextBlocks.length === 0) {
        const fallbackBlock: MarkdownBlock = {
          id: createEditorBlockId(),
          type: 'paragraph',
          text: insertedText?.replace(/\r\n?/g, '\n') ?? '',
        };
        updateBlocksAndFocus([fallbackBlock], { blockId: fallbackBlock.id, placement: 'start' });
        return true;
      }

      const resolvedFocusTarget =
        focusTarget && nextBlocks.some((block) => block.id === focusTarget?.blockId)
          ? focusTarget
          : {
              blockId: nextBlocks[0].id,
              placement: 'start' as const,
            };

      updateBlocksAndFocus(nextBlocks, resolvedFocusTarget);
      return true;
    },
    [parseBlocksFromEditorRoot, updateBlocksAndFocus]
  );

  const handleMarkdownPaste = useCallback(
    (blockId: string, text: string): boolean => {
      const node = blockRefs.current.get(blockId);
      const currentBlock = blocksRef.current.find((block) => block.id === blockId);
      if (!node || !currentBlock || !isTextEditableBlock(currentBlock)) {
        return false;
      }

      if (!looksLikeMarkdownPaste(text)) {
        return false;
      }

      const offsets = getSelectionOffsetsWithin(node);
      if (!offsets) {
        return false;
      }

      const currentValue = getTextEditableValue(currentBlock);
      const startOffset = markdownOffsetFromPlainTextOffset(currentValue, offsets.start);
      const endOffset = markdownOffsetFromPlainTextOffset(currentValue, offsets.end);
      const before = currentValue.slice(0, startOffset);
      const after = currentValue.slice(endOffset);

      const parsedBlocks = ensureBlocksNotEmpty(parseMarkdownToBlocks(text)).map((block, index) =>
        index === 0 ? cloneBlockWithId(block, blockId) : block
      );

      const replacement = [...parsedBlocks];
      const prependText = before.trim();
      const appendText = after.trim();

      if (prependText.length > 0) {
        const firstBlock = replacement[0];
        if (isTextEditableBlock(firstBlock)) {
          replacement[0] = setTextEditableValue(firstBlock, `${before}${getTextEditableValue(firstBlock)}`);
        } else {
          replacement.unshift({
            id: createEditorBlockId(),
            type: 'paragraph',
            text: before,
          });
        }
      }

      if (appendText.length > 0) {
        const lastIndex = replacement.length - 1;
        const lastBlock = replacement[lastIndex];
        if (isTextEditableBlock(lastBlock)) {
          replacement[lastIndex] = setTextEditableValue(lastBlock, `${getTextEditableValue(lastBlock)}${after}`);
        } else {
          replacement.push({
            id: createEditorBlockId(),
            type: 'paragraph',
            text: after,
          });
        }
      }

      replaceBlockWithBlocks(blockId, replacement);

      const lastReplacement = replacement[replacement.length - 1];
      setPendingFocus({
        blockId: lastReplacement.id,
        placement: 'end',
      });
      requestForcedBlockSync(replacement.map((block) => block.id));
      return true;
    },
    [replaceBlockWithBlocks, requestForcedBlockSync]
  );

  const handleTurnInto = useCallback(
    (blockId: string, target: TurnIntoAction) => {
      const block = blocksRef.current.find((item) => item.id === blockId);
      if (!block) return;
      const node = blockRefs.current.get(blockId);
      const offsets = node ? getSelectionOffsetsWithin(node) : null;
      const transformed = transformBlockType(block, target);
      requestForcedBlockSync([blockId]);
      commitBlocks(blocksRef.current.map((item) => (item.id === blockId ? transformed : item)));
      setMenuState(null);
      setPendingMenuBlockId(null);
      setPendingFocus(
        transformed.type === 'divider'
          ? null
          : transformed.type === 'table'
            ? {
                blockId,
                placement: 'start',
                tableRowIndex: 1,
                tableColumnIndex: 0,
              }
            : {
              blockId,
              placement: 'start',
              textOffset: offsets?.start ?? 0,
              }
      );
    },
    [commitBlocks, requestForcedBlockSync]
  );

  const handleTaskCheckboxToggle = useCallback(
    (input: HTMLInputElement) => {
      const blockId = getBlockIdFromNode(input);
      if (!blockId) return;

      const block = blocksRef.current.find((item) => item.id === blockId);
      const node = blockRefs.current.get(blockId);
      if (!block || block.type !== 'task-list' || !node) return;

      const listItem = input.closest('li');
      if (!(listItem instanceof HTMLElement)) return;

      const items = Array.from(node.querySelectorAll('li'));
      const itemIndex = items.indexOf(listItem);
      if (itemIndex < 0 || itemIndex >= block.items.length) return;

      const nextItems = block.items.map((item, index) =>
        index === itemIndex ? { ...item, checked: input.checked } : item
      );
      commitBlocks(
        blocksRef.current.map((item) =>
          item.id === blockId ? { ...block, items: nextItems } : item
        )
      );
    },
    [commitBlocks]
  );

  const handleDeleteBlock = useCallback(
    (blockId: string) => {
      const currentIndex = blocksRef.current.findIndex((item) => item.id === blockId);
      if (currentIndex < 0) return;

      const previousBlock = currentIndex > 0 ? blocksRef.current[currentIndex - 1] : null;
      const nextBlock =
        currentIndex < blocksRef.current.length - 1 ? blocksRef.current[currentIndex + 1] : null;
      const remainingBlocks = blocksRef.current.filter((item) => item.id !== blockId);

      if (remainingBlocks.length === 0) {
        const fallbackBlock: MarkdownBlock = {
          id: createEditorBlockId(),
          type: 'paragraph',
          text: '',
        };
        updateBlocksAndFocus([fallbackBlock], { blockId: fallbackBlock.id, placement: 'start' });
      } else {
        updateBlocksAndFocus(remainingBlocks, {
          blockId: nextBlock?.id ?? previousBlock?.id ?? remainingBlocks[0].id,
          placement: nextBlock ? 'start' : 'end',
        });
      }

      setMenuState(null);
      setPendingMenuBlockId(null);
    },
    [updateBlocksAndFocus]
  );

  const runInlineAction = useCallback(
    (action: InlineAction) => {
      if (!rootRef.current) return;
      const selectedBlockIds = getSelectedBlockIdsWithinRoot(rootRef.current);
      if (selectedBlockIds.length === 0) return;

      focusSelectionEditableHost(blockRefs.current.get(selectedBlockIds[0]) ?? null);

      switch (action) {
        case 'bold':
          document.execCommand('bold');
          break;
        case 'italic':
          document.execCommand('italic');
          break;
        case 'strikethrough':
          document.execCommand('strikeThrough');
          break;
        case 'link': {
          const href = window.prompt('输入链接地址', 'https://');
          if (!href) return;
          document.execCommand('createLink', false, href);
          break;
        }
        case 'code': {
          if (selectedBlockIds.length > 1) return;
          const selection = window.getSelection();
          if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;
          const selected = selection.toString();
          document.execCommand('insertHTML', false, `<code>${escapeHtml(selected)}</code>`);
          break;
        }
      }

      requestAnimationFrame(() => {
        selectedBlockIds.forEach((id) => syncBlockFromDom(id));
      });
    },
    [syncBlockFromDom]
  );

  const handleMaybeTriggerSlash = useCallback((blockId: string, plainText: string, rect: DOMRect) => {
    const match = plainText.match(/^\/([a-z0-9-]*)$/i);
    if (!match) {
      setSlashState((current) => (current?.blockId === blockId ? null : current));
      return;
    }

    setSlashState({
      blockId,
      query: match[1] ?? '',
      top: rect.bottom + 8,
      left: rect.left + 12,
      selectedIndex: 0,
    });
  }, []);

  const applySlashCommand = useCallback(
    (option: TurnIntoOption) => {
      if (!slashState) return;
      const block = blocksRef.current.find((item) => item.id === slashState.blockId);
      if (!block) return;

      const next = createBlockFromCommand(block, option.value);
      requestForcedBlockSync([slashState.blockId]);
      commitBlocks(blocksRef.current.map((item) => (item.id === slashState.blockId ? next : item)));
      setSlashState(null);
      setMenuState(null);
      setPendingFocus(
        next.type === 'divider'
          ? null
          : isListLikeBlock(next)
            ? { blockId: slashState.blockId, placement: 'start', listItemIndex: 0 }
            : { blockId: slashState.blockId, placement: 'start', textOffset: 0 }
      );
    },
    [commitBlocks, requestForcedBlockSync, slashState]
  );

  const handleBlockKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>, blockId: string) => {
      if (slashState?.blockId === blockId) {
        const options = filterSlashOptions(slashState.query, turnIntoOptions);
        if (event.key === 'ArrowDown' && options.length > 0) {
          event.preventDefault();
          setSlashState((current) =>
            current
              ? { ...current, selectedIndex: (current.selectedIndex + 1) % options.length }
              : current
          );
          return;
        }
        if (event.key === 'ArrowUp' && options.length > 0) {
          event.preventDefault();
          setSlashState((current) =>
            current
              ? {
                  ...current,
                  selectedIndex: (current.selectedIndex - 1 + options.length) % options.length,
                }
              : current
          );
          return;
        }
        if ((event.key === 'Enter' || event.key === 'Tab') && options.length > 0) {
          event.preventDefault();
          applySlashCommand(options[Math.min(slashState.selectedIndex, options.length - 1)]);
          return;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          setSlashState(null);
          return;
        }
      }

      const currentIndex = blocksRef.current.findIndex((item) => item.id === blockId);
      const currentBlock = currentIndex >= 0 ? blocksRef.current[currentIndex] : null;
      const node = blockRefs.current.get(blockId);
      const previousBlock = currentIndex > 0 ? blocksRef.current[currentIndex - 1] : null;
      const nextBlock =
        currentIndex >= 0 && currentIndex < blocksRef.current.length - 1
          ? blocksRef.current[currentIndex + 1]
          : null;

      if (
        currentBlock &&
        node &&
        currentBlock.type === 'table' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        const activeContext = getTableCellContext(node);
        if (activeContext && !event.shiftKey) {
          const offsets = getSelectionOffsetsWithin(activeContext.cell);
          const collapsedOffsets = offsets && offsets.collapsed ? offsets : null;
          const currentPlainText = activeContext.cell.textContent ?? '';
          const atCellStart =
            !!collapsedOffsets &&
            collapsedOffsets.start === 0 &&
            collapsedOffsets.end === 0;
          const atCellEnd =
            !!collapsedOffsets &&
            collapsedOffsets.start === currentPlainText.length &&
            collapsedOffsets.end === currentPlainText.length;

          if (collapsedOffsets) {
            if (event.key === 'ArrowLeft' && atCellStart) {
              event.preventDefault();
              if (activeContext.columnIndex > 0) {
                setPendingFocus({
                  blockId,
                  placement: 'end',
                  tableRowIndex: activeContext.rowIndex,
                  tableColumnIndex: activeContext.columnIndex - 1,
                });
              }
              return;
            }

            if (event.key === 'ArrowRight' && atCellEnd) {
              event.preventDefault();
              if (activeContext.columnIndex < activeContext.row.cells.length - 1) {
                setPendingFocus({
                  blockId,
                  placement: 'start',
                  tableRowIndex: activeContext.rowIndex,
                  tableColumnIndex: activeContext.columnIndex + 1,
                });
              }
              return;
            }

            if (event.key === 'ArrowUp') {
              event.preventDefault();
              if (activeContext.rowIndex > 0) {
                const rows = getTableRows(activeContext.table);
                const previousRow = rows[activeContext.rowIndex - 1];
                setPendingFocus({
                  blockId,
                  placement: collapsedOffsets.start <= 0 ? 'start' : 'end',
                  textOffset: collapsedOffsets.start,
                  tableRowIndex: activeContext.rowIndex - 1,
                  tableColumnIndex: Math.min(
                    activeContext.columnIndex,
                    Math.max(0, (previousRow?.cells.length ?? 1) - 1)
                  ),
                });
              }
              return;
            }

            if (event.key === 'ArrowDown') {
              event.preventDefault();
              if (activeContext.rowIndex < activeContext.rowCount - 1) {
                const rows = getTableRows(activeContext.table);
                const nextRow = rows[activeContext.rowIndex + 1];
                setPendingFocus({
                  blockId,
                  placement: collapsedOffsets.start <= 0 ? 'start' : 'end',
                  textOffset: collapsedOffsets.start,
                  tableRowIndex: activeContext.rowIndex + 1,
                  tableColumnIndex: Math.min(
                    activeContext.columnIndex,
                    Math.max(0, (nextRow?.cells.length ?? 1) - 1)
                  ),
                });
              }
              return;
            }
          }
        }

        if (event.key === 'Tab') {
          const context = activeContext ?? getFallbackTableCellContext(node);
          if (context) {
            event.preventDefault();

            if (event.shiftKey) {
              if (context.columnIndex > 0) {
                setPendingFocus({
                  blockId,
                  placement: 'end',
                  tableRowIndex: context.rowIndex,
                  tableColumnIndex: context.columnIndex - 1,
                });
                return;
              }

              if (context.rowIndex > 0) {
                const rows = getTableRows(context.table);
                const previousRow = rows[context.rowIndex - 1];
                setPendingFocus({
                  blockId,
                  placement: 'end',
                  tableRowIndex: context.rowIndex - 1,
                  tableColumnIndex: Math.max(0, previousRow.cells.length - 1),
                });
                return;
              }

              const previousBlock = currentIndex > 0 ? blocksRef.current[currentIndex - 1] : null;
              if (previousBlock) {
                setPendingFocus({ blockId: previousBlock.id, placement: 'end' });
              }
              return;
            }

            const isLastCellInRow = context.columnIndex >= context.row.cells.length - 1;
            const isLastRow = context.rowIndex >= context.rowCount - 1;

            if (!isLastCellInRow) {
              setPendingFocus({
                blockId,
                placement: 'start',
                tableRowIndex: context.rowIndex,
                tableColumnIndex: context.columnIndex + 1,
              });
              return;
            }

            if (!isLastRow) {
              setPendingFocus({
                blockId,
                placement: 'start',
                tableRowIndex: context.rowIndex + 1,
                tableColumnIndex: 0,
              });
              return;
            }

            const newRow = document.createElement('tr');
            for (let index = 0; index < context.columnCount; index += 1) {
              newRow.appendChild(createEmptyTableCell('td'));
            }

            if (context.isHeaderRow) {
              const body = getOrCreateTableBody(context.table);
              body.insertBefore(newRow, body.firstChild);
            } else {
              context.row.insertAdjacentElement('afterend', newRow);
            }

            syncBlockFromDom(blockId);
            setPendingFocus({
              blockId,
              placement: 'start',
              tableRowIndex: context.rowIndex + 1,
              tableColumnIndex: 0,
            });
            return;
          }
        }
      }

      if (
        currentBlock &&
        node &&
        isListLikeBlock(currentBlock) &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        const context = getListItemContext(node);
        if (context) {
          if (event.key === 'Enter' && !event.shiftKey && context.collapsed) {
            event.preventDefault();

            const items =
              currentBlock.type === 'task-list'
                ? [...currentBlock.items]
                : [...currentBlock.items];

            if (currentBlock.type === 'task-list') {
              const currentItem = items[context.itemIndex];
              if (!currentItem) return;

              if (!currentItem.text.trim()) {
                const remainingItems = items.filter((_, index) => index !== context.itemIndex);
                const exitBlock: MarkdownBlock = {
                  id: createEditorBlockId(),
                  type: 'paragraph',
                  text: '',
                };

                const replacement =
                  remainingItems.length > 0
                    ? [{ ...currentBlock, items: remainingItems }, exitBlock]
                    : [exitBlock];

                const nextBlocks = blocksRef.current.flatMap((item) =>
                  item.id === blockId ? replacement : [item]
                );
                requestForcedBlockSync([blockId]);
                updateBlocksAndFocus(nextBlocks, { blockId: exitBlock.id, placement: 'start' });
                return;
              }

              const sourceOffset = markdownOffsetFromPlainTextOffset(currentItem.text, context.offset);
              const before = currentItem.text.slice(0, sourceOffset);
              const after = currentItem.text.slice(sourceOffset);
              items[context.itemIndex] = { ...currentItem, text: before };
              items.splice(context.itemIndex + 1, 0, { checked: false, text: after });

              const nextBlocks = blocksRef.current.map((item) =>
                item.id === blockId ? { ...currentBlock, items } : item
              );
              requestForcedBlockSync([blockId]);
              updateBlocksAndFocus(nextBlocks, {
                blockId,
                placement: 'start',
                listItemIndex: context.itemIndex + 1,
              });
              return;
            }

            const currentItem = items[context.itemIndex];
            if (typeof currentItem !== 'string') return;

            if (!currentItem.trim()) {
              const remainingItems = items.filter((_, index) => index !== context.itemIndex);
              const exitBlock: MarkdownBlock = {
                id: createEditorBlockId(),
                type: 'paragraph',
                text: '',
              };

              const replacement =
                remainingItems.length > 0
                  ? [{ ...currentBlock, items: remainingItems }, exitBlock]
                  : [exitBlock];

              const nextBlocks = blocksRef.current.flatMap((item) =>
                item.id === blockId ? replacement : [item]
              );
              requestForcedBlockSync([blockId]);
              updateBlocksAndFocus(nextBlocks, { blockId: exitBlock.id, placement: 'start' });
              return;
            }

            const sourceOffset = markdownOffsetFromPlainTextOffset(currentItem, context.offset);
            const before = currentItem.slice(0, sourceOffset);
            const after = currentItem.slice(sourceOffset);
            items[context.itemIndex] = before;
            items.splice(context.itemIndex + 1, 0, after);

            const nextBlocks = blocksRef.current.map((item) =>
              item.id === blockId ? { ...currentBlock, items } : item
            );
            requestForcedBlockSync([blockId]);
            updateBlocksAndFocus(nextBlocks, {
              blockId,
              placement: 'start',
              listItemIndex: context.itemIndex + 1,
            });
            return;
          }

          if (event.key === 'Backspace' && context.collapsed && context.offset === 0) {
            const previousBlock = currentIndex > 0 ? blocksRef.current[currentIndex - 1] : null;

            if (currentBlock.type === 'task-list') {
              const items = [...currentBlock.items];
              const currentItem = items[context.itemIndex];
              if (!currentItem) return;

              event.preventDefault();

              if (!currentItem.text.trim()) {
                const remainingItems = items.filter((_, index) => index !== context.itemIndex);
                if (remainingItems.length === 0) {
                  const paragraphBlock: MarkdownBlock = {
                    id: blockId,
                    type: 'paragraph',
                    text: '',
                  };
                  const nextBlocks = blocksRef.current.map((item) =>
                    item.id === blockId ? paragraphBlock : item
                  );
                  requestForcedBlockSync([blockId]);
                  updateBlocksAndFocus(nextBlocks, { blockId, placement: 'start' });
                  return;
                }

                const nextBlocks = blocksRef.current.map((item) =>
                  item.id === blockId ? { ...currentBlock, items: remainingItems } : item
                );
                requestForcedBlockSync([blockId]);
                updateBlocksAndFocus(nextBlocks, {
                  blockId,
                  placement: 'end',
                  listItemIndex: Math.max(0, context.itemIndex - 1),
                });
                return;
              }

              if (context.itemIndex > 0) {
                const previousListItemNode = node.querySelectorAll('li')[context.itemIndex - 1] as HTMLElement | undefined;
                const previousItemTextOffset = previousListItemNode?.textContent?.length ?? 0;
                const previousItem = items[context.itemIndex - 1];
                items[context.itemIndex - 1] = {
                  ...previousItem,
                  text: `${previousItem.text}${currentItem.text}`,
                };
                items.splice(context.itemIndex, 1);
                const nextBlocks = blocksRef.current.map((item) =>
                  item.id === blockId ? { ...currentBlock, items } : item
                );
                requestForcedBlockSync([blockId]);
                updateBlocksAndFocus(nextBlocks, {
                  blockId,
                  placement: 'end',
                  listItemIndex: context.itemIndex - 1,
                  listItemTextOffset: previousItemTextOffset,
                });
                return;
              }

              const paragraphBlock: MarkdownBlock = {
                id: blockId,
                type: 'paragraph',
                text: currentItem.text,
              };
              const nextBlocks = blocksRef.current.map((item) =>
                item.id === blockId ? paragraphBlock : item
              );
              requestForcedBlockSync([blockId]);
              updateBlocksAndFocus(nextBlocks, {
                blockId,
                placement: 'start',
                textOffset: 0,
              });
              return;

              if (previousBlock) {
                setPendingFocus({ blockId: previousBlock.id, placement: 'end' });
              }
              return;
            }

            const items = [...currentBlock.items];
            const currentItem = items[context.itemIndex];
            if (typeof currentItem !== 'string') return;

            event.preventDefault();

            if (!currentItem.trim()) {
              const remainingItems = items.filter((_, index) => index !== context.itemIndex);
              if (remainingItems.length === 0) {
                const paragraphBlock: MarkdownBlock = {
                  id: blockId,
                  type: 'paragraph',
                  text: '',
                };
                const nextBlocks = blocksRef.current.map((item) =>
                  item.id === blockId ? paragraphBlock : item
                );
                requestForcedBlockSync([blockId]);
                updateBlocksAndFocus(nextBlocks, { blockId, placement: 'start' });
                return;
              }

              const nextBlocks = blocksRef.current.map((item) =>
                item.id === blockId ? { ...currentBlock, items: remainingItems } : item
              );
              requestForcedBlockSync([blockId]);
              updateBlocksAndFocus(nextBlocks, {
                blockId,
                placement: 'end',
                listItemIndex: Math.max(0, context.itemIndex - 1),
              });
              return;
            }

            if (context.itemIndex > 0) {
              const previousListItemNode = node.querySelectorAll('li')[context.itemIndex - 1] as HTMLElement | undefined;
              const previousItemTextOffset = previousListItemNode?.textContent?.length ?? 0;
              items[context.itemIndex - 1] = `${items[context.itemIndex - 1]}${currentItem}`;
              items.splice(context.itemIndex, 1);
              const nextBlocks = blocksRef.current.map((item) =>
                item.id === blockId ? { ...currentBlock, items } : item
              );
              requestForcedBlockSync([blockId]);
              updateBlocksAndFocus(nextBlocks, {
                blockId,
                placement: 'end',
                listItemIndex: context.itemIndex - 1,
                listItemTextOffset: previousItemTextOffset,
              });
              return;
            }

            const paragraphBlock: MarkdownBlock = {
              id: blockId,
              type: 'paragraph',
              text: currentItem,
            };
            const nextBlocks = blocksRef.current.map((item) =>
              item.id === blockId ? paragraphBlock : item
            );
            requestForcedBlockSync([blockId]);
            updateBlocksAndFocus(nextBlocks, {
              blockId,
              placement: 'start',
              textOffset: 0,
            });
            return;

            if (previousBlock) {
              setPendingFocus({ blockId: previousBlock.id, placement: 'end' });
            }
            return;
          }
        }
      }

      if (
        event.key === 'Enter' &&
        !event.shiftKey &&
        !event.metaKey &&
        !event.ctrlKey &&
        currentBlock &&
        node &&
        isTextEditableBlock(currentBlock) &&
        currentBlock.type !== 'code-block' &&
        currentBlock.type !== 'raw-markdown'
      ) {
        const offsets = getSelectionOffsetsWithin(node);
        if (offsets && offsets.collapsed) {
          event.preventDefault();

          const currentValue = getTextEditableValue(currentBlock);
          const startOffset = markdownOffsetFromPlainTextOffset(currentValue, offsets.start);
          const endOffset = markdownOffsetFromPlainTextOffset(currentValue, offsets.end);
          const before = currentValue.slice(0, startOffset);
          const after = currentValue.slice(endOffset);
          const currentReplacement = setTextEditableValue(currentBlock, before);
          const nextBlock: MarkdownBlock = { id: createEditorBlockId(), type: 'paragraph', text: after };
          const nextBlocks = blocksRef.current.flatMap((item) =>
            item.id === blockId ? [currentReplacement, nextBlock] : [item]
          );

          requestForcedBlockSync([blockId]);
          updateBlocksAndFocus(nextBlocks, { blockId: nextBlock.id, placement: 'start' });
          return;
        }
      }

      if (
        event.key === 'Backspace' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        currentBlock &&
        node &&
        isTextEditableBlock(currentBlock)
      ) {
        const offsets = getSelectionOffsetsWithin(node);
        const currentPlainText = node.textContent ?? '';

        if (offsets && offsets.collapsed && offsets.start === 0 && offsets.end === 0 && !previousBlock) {
          event.preventDefault();
          return;
        }

        if (offsets && offsets.collapsed && offsets.start === 0 && offsets.end === 0) {
          const currentValue = getTextEditableValue(currentBlock);
          const currentPlainText = node.textContent ?? '';
          const isEffectivelyEmpty = currentValue.trim().length === 0 && currentPlainText.trim().length === 0;
          const isHeadingMarkerOnly =
            currentBlock.type === 'paragraph' && isHeadingMarkerOnlyText(currentValue);

          if ((currentBlock.type === 'heading' && isEffectivelyEmpty) || isHeadingMarkerOnly) {
            event.preventDefault();
            const paragraphBlock: MarkdownBlock = {
              id: blockId,
              type: 'paragraph',
              text: '',
            };
            const nextBlocks = blocksRef.current.map((item) =>
              item.id === blockId ? paragraphBlock : item
            );
            requestForcedBlockSync([blockId]);
            updateBlocksAndFocus(nextBlocks, {
              blockId,
              placement: 'start',
              textOffset: 0,
            });
            return;
          }
        }

        if (offsets && offsets.collapsed && offsets.start === 0 && offsets.end === 0 && previousBlock) {
          event.preventDefault();

          const currentValue = getTextEditableValue(currentBlock);

          if (!currentValue.length) {
            const nextBlocks = blocksRef.current.filter((item) => item.id !== blockId);
            updateBlocksAndFocus(ensureBlocksNotEmpty(nextBlocks), {
              blockId: previousBlock.id,
              placement: 'end',
            });
            return;
          }

          if (
            isTextEditableBlock(previousBlock) &&
            previousBlock.type !== 'code-block' &&
            previousBlock.type !== 'raw-markdown' &&
            currentBlock.type !== 'code-block' &&
            currentBlock.type !== 'raw-markdown'
          ) {
            const previousValue = getTextEditableValue(previousBlock);
            const mergedPrevious = setTextEditableValue(
              previousBlock,
              `${previousValue}${currentValue}`
            );
            const nextBlocks = blocksRef.current.flatMap((item) => {
              if (item.id === previousBlock.id) return [mergedPrevious];
              if (item.id === blockId) return [];
              return [item];
            });

            updateBlocksAndFocus(nextBlocks, {
              blockId: previousBlock.id,
              placement: 'end',
              textOffset: previousValue.length,
            });
            return;
          }

          setPendingFocus({ blockId: previousBlock.id, placement: 'end' });
          return;
        }
      }

      if (
        event.key === 'Delete' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        currentBlock &&
        node &&
        isTextEditableBlock(currentBlock)
      ) {
        const offsets = getSelectionOffsetsWithin(node);
        const currentPlainText = node.textContent ?? '';

        if (
          offsets &&
          offsets.collapsed &&
          offsets.start === currentPlainText.length &&
          offsets.end === currentPlainText.length &&
          !nextBlock
        ) {
          event.preventDefault();
          return;
        }
      }

      const metaOrCtrl = isMac ? event.metaKey : event.ctrlKey;
      if (!metaOrCtrl) return;

      if (event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) {
          performRedo();
        } else {
          performUndo();
        }
      } else if (!isMac && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        performRedo();
      } else if (event.key.toLowerCase() === 'b') {
        event.preventDefault();
        runInlineAction('bold');
      } else if (event.key.toLowerCase() === 'i') {
        event.preventDefault();
        runInlineAction('italic');
      } else if (event.key.toLowerCase() === 'k') {
        event.preventDefault();
        runInlineAction('link');
      } else if (event.key.toLowerCase() === 's' && event.shiftKey) {
        event.preventDefault();
        runInlineAction('strikethrough');
      }
    },
    [
      applySlashCommand,
      performRedo,
      performUndo,
      requestForcedBlockSync,
      runInlineAction,
      slashState,
      turnIntoOptions,
      updateBlocksAndFocus,
    ]
  );

  useEffect(() => {
    const handleSelectionChange = (): void => {
      updateActiveEditingBlockFromSelection();
      const selection = window.getSelection();
      if (
        selection &&
        selection.rangeCount > 0 &&
        rootRef.current &&
        rootRef.current.contains(selection.anchorNode) &&
        rootRef.current.contains(selection.focusNode)
      ) {
        try {
          lastSelectionRangeRef.current = selection.getRangeAt(0).cloneRange();
        } catch {
          lastSelectionRangeRef.current = null;
        }
      }
      if (normalizeActiveTableGapSelection()) {
        hideInlineBubble();
        return;
      }
      if (selectionInProgressRef.current) {
        hideInlineBubble();
        return;
      }

      if (!inlineBubbleMouseSelectionRef.current) {
        hideInlineBubble();
        return;
      }

      scheduleInlineBubbleFromSelection();
    };

    const handleMouseDown = (event: MouseEvent): void => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-md-handle="true"]')) {
        return;
      }
      if (!rootRef.current?.contains(target) || target?.closest('[data-md-floating]')) {
        return;
      }

      selectionInProgressRef.current = true;
      inlineBubbleMouseSelectionRef.current = true;
      setIsPointerSelecting(true);
      hideInlineBubble();
    };

    const handleMouseUp = (): void => {
      if (!selectionInProgressRef.current) return;
      selectionInProgressRef.current = false;
      setIsPointerSelecting(false);
      requestAnimationFrame(() => {
        if (normalizeActiveTableGapSelection()) {
          hideInlineBubble();
          return;
        }
        scheduleInlineBubbleFromSelection();
      });
    };

    document.addEventListener('mousedown', handleMouseDown, true);
    document.addEventListener('mouseup', handleMouseUp, true);
    document.addEventListener('selectionchange', handleSelectionChange);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown, true);
      document.removeEventListener('mouseup', handleMouseUp, true);
      document.removeEventListener('selectionchange', handleSelectionChange);
    };
  }, [
    hideInlineBubble,
    normalizeActiveTableGapSelection,
    scheduleInlineBubbleFromSelection,
    updateActiveEditingBlockFromSelection,
  ]);

  useEffect(() => {
    return () => {
      if (inlineBubbleShowTimerRef.current != null) {
        window.clearTimeout(inlineBubbleShowTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent): void => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-md-floating]') || target?.closest('[data-md-handle="true"]')) {
        return;
      }
      setMenuState(null);
      setSlashState(null);
      setPendingMenuBlockId(null);
    };

    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  const slashOptions = slashState ? filterSlashOptions(slashState.query, turnIntoOptions) : [];
  const openMenuForBlock = useCallback((blockId: string, rect: DOMRect) => {
    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;
    const menuWidth = 220;
    const maxHeight = Math.min(
      FLOATING_MENU_MAX_HEIGHT,
      Math.max(180, viewportHeight - FLOATING_MENU_MARGIN * 2)
    );
    const anchorCenterY = rect.top + rect.height / 2;
    const minCenterY = FLOATING_MENU_MARGIN + maxHeight / 2;
    const maxCenterY = viewportHeight - FLOATING_MENU_MARGIN - maxHeight / 2;
    const top = Math.min(Math.max(anchorCenterY, minCenterY), maxCenterY);
    const left = Math.max(
      FLOATING_MENU_MARGIN,
      Math.min(rect.left - menuWidth - 10, viewportWidth - menuWidth - FLOATING_MENU_MARGIN)
    );

    setMenuState({
      blockId,
      top,
      left,
      maxHeight,
    });
    setPendingMenuBlockId(null);
  }, []);

  return (
    <div
      ref={rootRef}
      style={{
        position: 'relative',
        minHeight: 360,
        padding: '10px 12px 54px',
        outline: 'none',
      }}
      contentEditable
      suppressContentEditableWarning
      spellCheck
      onMouseDownCapture={handleRootPointerDownCapture}
      onFocusCapture={() => updateActiveEditingBlockFromSelection()}
      onBlurCapture={() => {
        requestAnimationFrame(() => updateActiveEditingBlockFromSelection());
      }}
      onBeforeInput={(event) => {
        if (!rootRef.current) return;
        const nativeEvent = event.nativeEvent as InputEvent | undefined;
        const inputType = nativeEvent?.inputType ?? '';
        const selection = window.getSelection();
        const selectionBlockId = getBlockIdFromNode(selection?.anchorNode ?? null);

        if (inputType === 'historyUndo') {
          event.preventDefault();
          performUndo();
          return;
        }

        if (inputType === 'historyRedo') {
          event.preventDefault();
          performRedo();
          return;
        }

        if (selectionBlockId) {
          const selectionBlock = blocksRef.current.find((block) => block.id === selectionBlockId);
          const selectionNode = blockRefs.current.get(selectionBlockId);
          if (selectionBlock?.type === 'table' && selectionNode && normalizeTableGapSelection(selectionNode)) {
            const isDeletion = inputType.startsWith('delete');
            const isTextReplacement =
              inputType === 'insertText' ||
              inputType === 'insertCompositionText' ||
              inputType === 'insertFromComposition' ||
              inputType === 'insertReplacementText';

            if (isDeletion || isTextReplacement) {
              event.preventDefault();
              shouldSyncRootFromNextInputRef.current = false;
              setActiveEditingBlockId(selectionBlockId);

              if (isTextReplacement) {
                const insertedText = nativeEvent?.data ?? '';
                if (insertedText) {
                  insertPlainTextAtSelection(insertedText);
                  requestAnimationFrame(() => {
                    syncBlockFromDom(selectionBlockId);
                  });
                }
              }
              return;
            }
          }
        }

        const selectedBlockIds = getSelectedBlockIdsWithinRoot(rootRef.current);
        const shouldSyncWholeEditor = selectedBlockIds.length > 1;
        shouldSyncRootFromNextInputRef.current = shouldSyncWholeEditor;
        if (!shouldSyncWholeEditor) return;

        const isDeletion = inputType.startsWith('delete');
        const isTextReplacement =
          inputType === 'insertText' ||
          inputType === 'insertCompositionText' ||
          inputType === 'insertFromComposition' ||
          inputType === 'insertReplacementText';

        if (!isDeletion && !isTextReplacement) {
          return;
        }

        const insertedText = isDeletion ? null : nativeEvent?.data ?? '';
        if (!applyMultiBlockSelectionMutation(insertedText)) {
          return;
        }

        event.preventDefault();
        shouldSyncRootFromNextInputRef.current = false;
        setActiveEditingBlockId(null);
      }}
      onInput={(event) => {
        const shouldSyncWholeEditor = shouldSyncRootFromNextInputRef.current;
        shouldSyncRootFromNextInputRef.current = false;
        const target = event.target as Node | null;
        const blockId = getBlockIdFromNode(target);
        if (isComposingRef.current) {
          if (blockId) {
            setActiveEditingBlockId(blockId);
          }
          return;
        }
        if (shouldSyncWholeEditor || !blockId) {
          syncEditorFromRootDom();
          setActiveEditingBlockId(null);
          return;
        }

        setActiveEditingBlockId(blockId);
        syncBlockFromDom(blockId);
        const node = blockRefs.current.get(blockId);
        if (!node) return;
        const plainText = (node.textContent ?? '').trim();
        handleMaybeTriggerSlash(blockId, plainText, node.getBoundingClientRect());
      }}
      onKeyDown={(event) => {
        inlineBubbleMouseSelectionRef.current = false;
        setInlineBubble(null);
        if (
          rootRef.current &&
          (event.key === 'Backspace' || event.key === 'Delete') &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.altKey
        ) {
          const selectedBlockIds = getSelectedBlockIdsWithinRoot(rootRef.current);
          if (selectedBlockIds.length > 1 && applyMultiBlockSelectionMutation(null)) {
            event.preventDefault();
            setActiveEditingBlockId(null);
            return;
          }
        }

        const selection = window.getSelection();
        const blockId =
          getBlockIdFromNode(selection?.anchorNode ?? null) ||
          getBlockIdFromNode(event.target as Node | null);
        if (!blockId) return;
        handleBlockKeyDown(event, blockId);
      }}
      onClick={(event) => {
        const target = event.target;
        if (!(target instanceof HTMLInputElement) || target.type !== 'checkbox') return;
        handleTaskCheckboxToggle(target);
      }}
      onPaste={(event) => {
        const text = event.clipboardData?.getData('text/plain');
        if (!text) return;
        const selectedBlockIds = rootRef.current
          ? getSelectedBlockIdsWithinRoot(rootRef.current)
          : [];
        const shouldSyncWholeEditor = selectedBlockIds.length > 1;

        const blockId =
          getBlockIdFromNode(window.getSelection()?.anchorNode ?? null) ||
          getBlockIdFromNode(event.target as Node | null);

        event.preventDefault();
        if (!shouldSyncWholeEditor && blockId && handleMarkdownPaste(blockId, text)) {
          return;
        }

        if (shouldSyncWholeEditor && applyMultiBlockSelectionMutation(text)) {
          setActiveEditingBlockId(null);
          return;
        }

        insertPlainTextAtSelection(text);
        if (shouldSyncWholeEditor) {
          requestAnimationFrame(() => {
            syncEditorFromRootDom();
          });
          return;
        }

        if (blockId) {
          requestAnimationFrame(() => {
            const node = blockRefs.current.get(blockId);
            if (!node || !isNodeConnectedToDocument(node)) return;
            syncBlockFromDom(blockId);
          });
        }
      }}
      onCompositionStart={() => {
        isComposingRef.current = true;
      }}
      onCompositionEnd={(event) => {
        isComposingRef.current = false;
        const target = event.target as Node | null;
        const blockId = getBlockIdFromNode(target);
        if (!blockId) {
          syncEditorFromRootDom();
          setActiveEditingBlockId(null);
          return;
        }

        setActiveEditingBlockId(blockId);
        syncBlockFromDom(blockId);
        const node = blockRefs.current.get(blockId);
        if (!node) return;
        const plainText = (node.textContent ?? '').trim();
        handleMaybeTriggerSlash(blockId, plainText, node.getBoundingClientRect());
      }}
    >
      {blocks.map((block) => (
        <EditableBlock
          key={block.id}
          block={block}
          placeholder={placeholder}
          showPlaceholder={blocks.length === 1}
          isEditing={activeEditingBlockId === block.id}
          shouldForceSync={forceSyncVersion >= 0 && forceSyncBlockIdsRef.current.has(block.id)}
          handleVisible={
            !isPointerSelecting &&
            (hoveredBlockId === block.id ||
              menuState?.blockId === block.id ||
              pendingMenuBlockId === block.id)
          }
          handleHighlighted={menuState?.blockId === block.id || pendingMenuBlockId === block.id}
          isActive={menuState?.blockId === block.id || pendingMenuBlockId === block.id}
          onHandleMouseDown={setPendingMenuBlockId}
          onForcedSyncComplete={handleForcedSyncComplete}
          onHoverChange={setHoveredBlockId}
          onTableAction={handleTableAction}
          onInsertParagraphAfter={insertParagraphAfterBlock}
          registerRef={(blockId, node) => {
            if (node) {
              blockRefs.current.set(blockId, node);
            } else {
              blockRefs.current.delete(blockId);
            }
          }}
          onHandleClick={(blockId, rect) => {
            openMenuForBlock(blockId, rect);
          }}
        />
      ))}

      {menuState && (
        <div
          data-md-floating
          contentEditable={false}
          className={menuScroll.scrollbarClassName}
          onScroll={menuScroll.handleScroll}
          style={{
            position: 'fixed',
            top: menuState.top,
            left: menuState.left,
            transform: menuVisible
              ? 'translateY(-50%) scale(1)'
              : 'translateY(-50%) scale(.985)',
            zIndex: 120,
            width: 220,
            padding: 6,
            maxHeight: menuState.maxHeight,
            overflowY: 'auto',
            borderRadius: 12,
            background: 'var(--c-surface)',
            border: '1px solid color-mix(in srgb, var(--c-border) 52%, transparent)',
            boxShadow: '0 16px 36px var(--c-shadow-sm)',
            opacity: menuVisible ? 1 : 0,
            transformOrigin: 'right center',
            transition: 'opacity .14s ease-out, transform .14s ease-out',
          }}
        >
          <div
            style={{
              padding: '6px 10px 8px',
              fontSize: 11,
              color: 'var(--c-fg-subtle)',
              fontWeight: 600,
            }}
          >
            {getTurnIntoMenuTitle(locale)}
          </div>
          {turnIntoOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => handleTurnInto(menuState.blockId, option.value)}
              onMouseEnter={() => setHoveredTurnInto(option.value)}
              onMouseLeave={() => setHoveredTurnInto(null)}
              style={{
                width: '100%',
                border: 'none',
                borderRadius: 9,
                background:
                  hoveredTurnInto === option.value || currentTurnInto === option.value
                    ? 'var(--c-elevated)'
                    : 'transparent',
                color: 'var(--c-fg)',
                textAlign: 'left',
                padding: '9px 10px',
                cursor: 'pointer',
                position: 'relative',
              }}
            >
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <span>{option.label}</span>
              </div>
            </button>
          ))}
          <div
            style={{
              height: 1,
              margin: '6px 8px',
              background: 'var(--c-border-subtle)',
            }}
          />
          <button
            type="button"
            onClick={() => handleDeleteBlock(menuState.blockId)}
            style={{
              width: '100%',
              border: 'none',
              borderRadius: 9,
              background: 'transparent',
              color: 'var(--c-danger)',
              textAlign: 'left',
              padding: '10px 10px',
              cursor: 'pointer',
              fontSize: 13,
              fontWeight: 600,
            }}
            onMouseEnter={(event) => {
              event.currentTarget.style.background = 'color-mix(in srgb, var(--c-danger) 8%, transparent)';
            }}
            onMouseLeave={(event) => {
              event.currentTarget.style.background = 'transparent';
            }}
          >
            Delete block
          </button>
        </div>
      )}

      {inlineBubble && (
        <div
          data-md-floating
          contentEditable={false}
          style={{
            position: 'fixed',
            top: inlineBubble.top,
            left: inlineBubble.left,
            transform: inlineBubbleVisible
              ? 'translateX(-50%) translateY(0) scale(1)'
              : 'translateX(-50%) translateY(6px) scale(.985)',
            zIndex: 130,
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            padding: 6,
            borderRadius: 12,
            background: 'var(--c-nav)',
            border: '1px solid var(--c-border)',
            boxShadow: '0 16px 36px rgba(0,0,0,.32)',
            opacity: inlineBubbleVisible ? 1 : 0,
            pointerEvents: inlineBubbleVisible ? 'auto' : 'none',
            transition: 'opacity .16s ease-out, transform .16s ease-out',
          }}
        >
          {INLINE_BUBBLE_ACTIONS.map((action) => (
            <button
              key={action.value}
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => runInlineAction(action.value)}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--c-fg)',
                borderRadius: 8,
                minWidth: 32,
                height: 30,
                padding: '0 8px',
                cursor: 'pointer',
                fontSize: action.value === 'bold' ? 14 : 13,
                fontWeight: action.value === 'bold' ? 700 : 500,
              }}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}

      {slashState && slashOptions.length > 0 && (
        <div
          data-md-floating
          contentEditable={false}
          style={{
            position: 'fixed',
            top: slashState.top,
            left: slashState.left,
            zIndex: 125,
            width: 240,
            padding: 6,
            borderRadius: 12,
            background: 'var(--c-surface)',
            border: '1px solid var(--c-border)',
            boxShadow: '0 16px 36px var(--c-shadow-sm)',
          }}
        >
          <div
            style={{
              padding: '6px 10px 8px',
              fontSize: 11,
              color: 'var(--c-fg-subtle)',
            }}
          >
            输入命令以转换当前块
          </div>
          {slashOptions.map((option, index) => (
            <button
              key={option.value}
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => applySlashCommand(option)}
              style={{
                width: '100%',
                border: 'none',
                borderRadius: 9,
                background:
                  index === slashState.selectedIndex ? 'var(--c-elevated)' : 'transparent',
                color: 'var(--c-fg)',
                textAlign: 'left',
                padding: '9px 10px',
                cursor: 'pointer',
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 600 }}>{option.label}</div>
              <div style={{ fontSize: 11, color: 'var(--c-fg-muted)', marginTop: 2 }}>
                /{option.aliases[0]}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
