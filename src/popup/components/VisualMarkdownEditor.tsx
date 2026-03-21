import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import TurndownService from 'turndown';
import { renderMarkdownPreviewHtml } from './MarkdownPreview';
import {
  cloneBlockWithId,
  ensureBlocksNotEmpty,
  parseMarkdownToBlocks,
  serializeBlockToMarkdown,
  serializeBlocksToMarkdown,
  transformBlockType,
  type MarkdownBlock,
} from '../lib/markdownBlocks';

interface VisualMarkdownEditorProps {
  content: string;
  onChange: (value: string) => void;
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
  | 'divider';

type InlineAction = 'bold' | 'italic' | 'code' | 'link' | 'strikethrough';

interface TurnIntoOption {
  label: string;
  value: TurnIntoAction;
  description: string;
  aliases: string[];
}

interface MenuState {
  blockId: string;
  top: number;
  left: number;
  maxHeight: number;
}

interface InlineBubbleState {
  blockId: string;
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

const TURN_INTO_OPTIONS: TurnIntoOption[] = [
  { label: 'Text', value: 'paragraph', description: '普通正文段落', aliases: ['text', 'p'] },
  { label: 'Heading 1', value: 'heading-1', description: '一级标题', aliases: ['h1', 'heading1'] },
  { label: 'Heading 2', value: 'heading-2', description: '二级标题', aliases: ['h2', 'heading2'] },
  { label: 'Heading 3', value: 'heading-3', description: '三级标题', aliases: ['h3', 'heading3'] },
  { label: 'Quote', value: 'blockquote', description: '引用块', aliases: ['quote', 'blockquote'] },
  { label: 'Bulleted list', value: 'bulleted-list', description: '无序列表', aliases: ['bulleted', 'bullet', 'ul', 'list'] },
  { label: 'Numbered list', value: 'numbered-list', description: '有序列表', aliases: ['numbered', 'ordered', 'ol'] },
  { label: 'To-do list', value: 'task-list', description: '待办列表', aliases: ['todo', 'task', 'checklist'] },
  { label: 'Code block', value: 'code-block', description: '代码块', aliases: ['code', 'codeblock'] },
  { label: 'Divider', value: 'divider', description: '分隔线', aliases: ['divider', 'hr', 'line'] },
];

const INLINE_BUBBLE_ACTIONS: Array<{ label: string; value: InlineAction }> = [
  { label: 'B', value: 'bold' },
  { label: 'I', value: 'italic' },
  { label: '</>', value: 'code' },
  { label: 'Link', value: 'link' },
  { label: 'S', value: 'strikethrough' },
];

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

const slugify = (value: string): string => value.toLowerCase().replace(/\s+/g, '-');

const getBlockIdFromNode = (node: Node | null): string | null => {
  if (!node) return null;
  const element = (node instanceof HTMLElement ? node : node.parentElement)?.closest('[data-block-id]');
  return element instanceof HTMLElement ? element.dataset.blockId ?? null : null;
};

const filterSlashOptions = (query: string): TurnIntoOption[] => {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return TURN_INTO_OPTIONS;

  return TURN_INTO_OPTIONS.filter((option) => {
    const label = option.label.toLowerCase();
    const value = slugify(option.value);
    return label.includes(normalized) || value.includes(normalized) || option.aliases.some((alias) => alias.includes(normalized));
  });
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
    case 'divider':
      return transformed;
    default:
      return 'text' in transformed ? { ...transformed, text: '' } : transformed;
  }
};

interface EditableBlockProps {
  block: MarkdownBlock;
  placeholder?: string;
  showPlaceholder: boolean;
  handleVisible: boolean;
  handleHighlighted: boolean;
  isActive: boolean;
  onHandleClick: (blockId: string, rect: DOMRect) => void;
  onInputHtml: (blockId: string, html: string) => void;
  onMaybeTriggerSlash: (blockId: string, plainText: string, rect: DOMRect) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>, blockId: string) => void;
  onHoverChange: (blockId: string | null) => void;
  registerRef: (blockId: string, node: HTMLDivElement | null) => void;
}

const EditableBlock: React.FC<EditableBlockProps> = ({
  block,
  placeholder,
  showPlaceholder,
  handleVisible,
  handleHighlighted,
  isActive,
  onHandleClick,
  onInputHtml,
  onMaybeTriggerSlash,
  onKeyDown,
  onHoverChange,
  registerRef,
}) => {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [isHandleHovered, setIsHandleHovered] = useState(false);
  const blockMarkdown = useMemo(() => serializeBlockToMarkdown(block), [block]);
  const blockHtml = useMemo(() => {
    if (block.type === 'raw-markdown') {
      return '';
    }
    return renderMarkdownPreviewHtml(blockMarkdown);
  }, [block.type, blockMarkdown]);

  useEffect(() => {
    const node = contentRef.current;
    if (!node) return;
    if (document.activeElement === node) return;

    if (block.type === 'raw-markdown') {
      const nextText = block.raw;
      if (node.textContent !== nextText) {
        node.textContent = nextText;
      }
      return;
    }

    if (node.innerHTML !== blockHtml) {
      node.innerHTML = blockHtml;
    }
  }, [block.type, blockHtml, block]);

  const emptyBlock =
    (block.type === 'paragraph' && block.text.trim().length === 0) ||
    (block.type === 'heading' && block.text.trim().length === 0) ||
    (block.type === 'blockquote' && block.text.trim().length === 0) ||
    (block.type === 'bulleted-list' && block.items.every((item) => item.trim().length === 0)) ||
    (block.type === 'numbered-list' && block.items.every((item) => item.trim().length === 0)) ||
    (block.type === 'task-list' && block.items.every((item) => item.text.trim().length === 0)) ||
    (block.type === 'code-block' && block.code.trim().length === 0);

  return (
    <div
      data-block-id={block.id}
      onMouseEnter={() => onHoverChange(block.id)}
      onMouseLeave={() => onHoverChange(null)}
      style={{
        position: 'relative',
        paddingLeft: 26,
        marginBottom: 6,
        minHeight: block.type === 'divider' ? 18 : 34,
      }}
    >
      <button
        type="button"
        aria-label="Block actions"
        onMouseDown={(event) => event.preventDefault()}
        onMouseEnter={() => setIsHandleHovered(true)}
        onMouseLeave={() => setIsHandleHovered(false)}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          onHandleClick(block.id, rect);
        }}
        style={{
          position: 'absolute',
          left: 0,
          top: block.type === 'divider' ? 3 : 5,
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
          boxShadow: handleHighlighted || isHandleHovered ? 'inset 0 0 0 1px var(--c-border)' : 'none',
          transition: 'opacity .14s ease, background .14s ease, color .14s ease, box-shadow .14s ease',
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
            boxShadow: isActive ? 'inset 0 0 0 1px color-mix(in srgb, var(--c-brand) 34%, var(--c-border))' : 'none',
            transition: 'background .14s ease, box-shadow .14s ease',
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
          style={{
            position: 'relative',
            borderRadius: 12,
            background: isActive ? 'var(--c-elevated)' : 'transparent',
            boxShadow: isActive ? 'inset 0 0 0 1px color-mix(in srgb, var(--c-brand) 34%, var(--c-border))' : 'none',
            transition: 'background .14s ease, box-shadow .14s ease',
          }}
        >
          {showPlaceholder && emptyBlock && (
            <div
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

          <div
            ref={(node) => {
              contentRef.current = node;
              registerRef(block.id, node);
            }}
            className={block.type === 'raw-markdown' ? '' : 'cs-md'}
            contentEditable
            suppressContentEditableWarning
            spellCheck={block.type !== 'code-block' && block.type !== 'raw-markdown'}
            data-block-id={block.id}
            onKeyDown={(event) => onKeyDown(event, block.id)}
            onInput={(event) => {
              const node = event.currentTarget;
              const plainText = (node.textContent ?? '').trim();
              onInputHtml(block.id, block.type === 'raw-markdown' ? escapeHtml(node.textContent ?? '') : node.innerHTML);
              onMaybeTriggerSlash(block.id, plainText, node.getBoundingClientRect());
            }}
            onBlur={(event) => {
              const node = event.currentTarget;
              const plainText = (node.textContent ?? '').trim();
              onMaybeTriggerSlash(block.id, plainText, node.getBoundingClientRect());
            }}
            style={{
              minHeight: block.type === 'code-block' || block.type === 'raw-markdown' ? 96 : 34,
              padding: block.type === 'code-block' || block.type === 'raw-markdown' ? '14px' : '8px 12px',
              outline: 'none',
              borderRadius: 10,
              border:
                block.type === 'raw-markdown'
                  ? '1px dashed var(--c-warning)'
                  : '1px solid transparent',
              background:
                block.type === 'raw-markdown'
                  ? 'color-mix(in srgb, var(--c-warning) 10%, transparent)'
                  : 'transparent',
              overflow: 'visible',
              whiteSpace: block.type === 'raw-markdown' ? 'pre-wrap' : undefined,
              fontFamily:
                block.type === 'code-block' || block.type === 'raw-markdown'
                  ? "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace"
                  : undefined,
            }}
          />
          {block.type === 'raw-markdown' && (
            <div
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
  placeholder = BLOCK_PLACEHOLDER,
}) => {
  const turndown = useMemo(() => {
    const service = new TurndownService({
      headingStyle: 'atx',
      bulletListMarker: '-',
      codeBlockStyle: 'fenced',
    });
    return service;
  }, []);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const blockRefs = useRef(new Map<string, HTMLDivElement>());
  const lastSerializedRef = useRef(content);
  const [blocks, setBlocks] = useState<MarkdownBlock[]>(() => ensureBlocksNotEmpty(parseMarkdownToBlocks(content)));
  const blocksRef = useRef(blocks);
  const [hoveredBlockId, setHoveredBlockId] = useState<string | null>(null);
  const [hoveredTurnInto, setHoveredTurnInto] = useState<TurnIntoAction | null>(null);
  const [menuState, setMenuState] = useState<MenuState | null>(null);
  const [inlineBubble, setInlineBubble] = useState<InlineBubbleState | null>(null);
  const [slashState, setSlashState] = useState<SlashState | null>(null);

  useEffect(() => {
    blocksRef.current = blocks;
  }, [blocks]);

  useEffect(() => {
    if (content === lastSerializedRef.current) return;
    const nextBlocks = ensureBlocksNotEmpty(parseMarkdownToBlocks(content));
    blocksRef.current = nextBlocks;
    setBlocks(nextBlocks);
  }, [content]);

  const commitBlocks = useCallback(
    (nextBlocks: MarkdownBlock[]) => {
      const nextMarkdown = serializeBlocksToMarkdown(nextBlocks);
      const editorBlocks = ensureBlocksNotEmpty(nextBlocks);
      blocksRef.current = editorBlocks;
      setBlocks(editorBlocks);
      lastSerializedRef.current = nextMarkdown;
      onChange(nextMarkdown);
    },
    [onChange]
  );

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

  const syncBlockFromDom = useCallback(
    (blockId: string) => {
      const node = blockRefs.current.get(blockId);
      if (!node) return;

      const currentBlock = blocksRef.current.find((block) => block.id === blockId);
      if (!currentBlock) return;

      if (currentBlock.type === 'raw-markdown') {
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

  const handleBlockHtmlInput = useCallback(
    (blockId: string, html: string) => {
      void html;
      syncBlockFromDom(blockId);
    },
    [syncBlockFromDom]
  );

  const handleTurnInto = useCallback(
    (blockId: string, target: TurnIntoAction) => {
      const block = blocksRef.current.find((item) => item.id === blockId);
      if (!block) return;
      const transformed = transformBlockType(block, target);
      commitBlocks(blocksRef.current.map((item) => (item.id === blockId ? transformed : item)));
      setMenuState(null);
    },
    [commitBlocks]
  );

  const runInlineAction = useCallback(
    (action: InlineAction, blockId: string) => {
      const node = blockRefs.current.get(blockId);
      if (!node) return;
      node.focus();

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
          const selection = window.getSelection();
          if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;
          const selected = selection.toString();
          document.execCommand('insertHTML', false, `<code>${escapeHtml(selected)}</code>`);
          break;
        }
      }

      requestAnimationFrame(() => syncBlockFromDom(blockId));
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
      commitBlocks(blocksRef.current.map((item) => (item.id === slashState.blockId ? next : item)));
      setSlashState(null);
      setMenuState(null);

      requestAnimationFrame(() => {
        const node = blockRefs.current.get(slashState.blockId);
        node?.focus();
      });
    },
    [commitBlocks, slashState]
  );

  const handleBlockKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>, blockId: string) => {
      if (slashState?.blockId === blockId) {
        const options = filterSlashOptions(slashState.query);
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

      const metaOrCtrl = isMac ? event.metaKey : event.ctrlKey;
      if (!metaOrCtrl) return;

      if (event.key.toLowerCase() === 'b') {
        event.preventDefault();
        runInlineAction('bold', blockId);
      } else if (event.key.toLowerCase() === 'i') {
        event.preventDefault();
        runInlineAction('italic', blockId);
      } else if (event.key.toLowerCase() === 'k') {
        event.preventDefault();
        runInlineAction('link', blockId);
      } else if (event.key.toLowerCase() === 's' && event.shiftKey) {
        event.preventDefault();
        runInlineAction('strikethrough', blockId);
      }
    },
    [applySlashCommand, runInlineAction, slashState]
  );

  useEffect(() => {
    const handleSelectionChange = (): void => {
      const selection = document.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0 || !rootRef.current) {
        setInlineBubble(null);
        return;
      }

      const anchorBlockId = getBlockIdFromNode(selection.anchorNode);
      const focusBlockId = getBlockIdFromNode(selection.focusNode);

      if (!anchorBlockId || anchorBlockId !== focusBlockId) {
        setInlineBubble(null);
        return;
      }

      const range = selection.getRangeAt(0);
      if (!rootRef.current.contains(range.commonAncestorContainer)) {
        setInlineBubble(null);
        return;
      }

      const rect = range.getBoundingClientRect();
      if (!rect.width && !rect.height) {
        setInlineBubble(null);
        return;
      }

      setInlineBubble({
        blockId: anchorBlockId,
        top: rect.top - 46,
        left: rect.left + rect.width / 2,
      });
    };

    document.addEventListener('selectionchange', handleSelectionChange);
    return () => document.removeEventListener('selectionchange', handleSelectionChange);
  }, []);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent): void => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-md-floating]')) return;
      setMenuState(null);
      setSlashState(null);
    };

    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  const slashOptions = slashState ? filterSlashOptions(slashState.query) : [];
  const openMenuForBlock = useCallback((blockId: string, rect: DOMRect) => {
    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;
    const estimatedHeight = FLOATING_MENU_MAX_HEIGHT;
    const preferredTop = rect.bottom + 6;
    const top =
      preferredTop + estimatedHeight <= viewportHeight - FLOATING_MENU_MARGIN
        ? preferredTop
        : Math.max(FLOATING_MENU_MARGIN, rect.top - estimatedHeight + rect.height);
    const left = Math.min(rect.left, viewportWidth - 220 - FLOATING_MENU_MARGIN);
    const maxHeight = Math.max(180, viewportHeight - top - FLOATING_MENU_MARGIN);

    setMenuState({
      blockId,
      top,
      left: Math.max(FLOATING_MENU_MARGIN, left),
      maxHeight,
    });
  }, []);

  return (
    <div
      ref={rootRef}
      style={{
        position: 'relative',
        minHeight: 360,
        padding: '10px 12px 54px',
      }}
    >
      {blocks.map((block) => (
        <EditableBlock
          key={block.id}
          block={block}
          placeholder={placeholder}
          showPlaceholder={blocks.length === 1}
          handleVisible={hoveredBlockId === block.id || menuState?.blockId === block.id}
          handleHighlighted={menuState?.blockId === block.id}
          isActive={menuState?.blockId === block.id}
          onHoverChange={setHoveredBlockId}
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
          onInputHtml={handleBlockHtmlInput}
          onMaybeTriggerSlash={handleMaybeTriggerSlash}
          onKeyDown={handleBlockKeyDown}
        />
      ))}

      {menuState && (
        <div
          data-md-floating
          style={{
            position: 'fixed',
            top: menuState.top,
            left: menuState.left,
            zIndex: 120,
            width: 220,
            padding: 6,
            maxHeight: menuState.maxHeight,
            overflowY: 'auto',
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
              textTransform: 'uppercase',
              letterSpacing: '.06em',
            }}
          >
            Turn into
          </div>
          {TURN_INTO_OPTIONS.map((option) => (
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
                  hoveredTurnInto === option.value ? 'var(--c-elevated)' : 'transparent',
                color: 'var(--c-fg)',
                textAlign: 'left',
                padding: '9px 10px',
                cursor: 'pointer',
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 600 }}>{option.label}</div>
              <div style={{ fontSize: 11, color: 'var(--c-fg-muted)', marginTop: 2 }}>{option.description}</div>
            </button>
          ))}
        </div>
      )}

      {inlineBubble && (
        <div
          data-md-floating
          style={{
            position: 'fixed',
            top: inlineBubble.top,
            left: inlineBubble.left,
            transform: 'translateX(-50%)',
            zIndex: 130,
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            padding: 6,
            borderRadius: 12,
            background: 'var(--c-nav)',
            border: '1px solid var(--c-border)',
            boxShadow: '0 16px 36px rgba(0,0,0,.32)',
          }}
        >
          {INLINE_BUBBLE_ACTIONS.map((action) => (
            <button
              key={action.value}
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => runInlineAction(action.value, inlineBubble.blockId)}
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
