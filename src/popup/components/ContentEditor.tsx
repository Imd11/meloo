import React, { useEffect, useRef, useState } from 'react';
import type { ContentType } from '@/shared/types';
import { MediaUploader } from './MediaUploader';
import { VisualMarkdownEditor } from './VisualMarkdownEditor';
import { applyInlineMarkdownFormat } from '../lib/markdownInline';
import type { FileSyncState } from '../hooks/useFileTree';
import type { AgentApprovalRequest } from '../lib/agentRuntime';
import { useI18n } from '../i18n';
import {
  applyStagedReviewDecisions,
  buildStagedReviewDiff,
  type ReviewChangeBlock,
  type ReviewDecision,
} from '../lib/reviewDiff';
import { LightbulbIcon } from './agentic/icons';

interface ContentEditorProps {
  contentType: ContentType;
  title: string;
  onTitleChange: (v: string) => void;
  content: string;
  onContentChange: (v: string) => void;
  onRegisterInsertContentHandler?: (handler: ((text: string) => void) | null) => void;
  activeFileName?: string;
  fileSyncState?: FileSyncState;
  bodyScrollClassName?: string;
  onBodyScroll?: React.UIEventHandler<HTMLDivElement>;
  stagedReview?: AgentApprovalRequest | null;
  stagedReviewMatchesContext?: boolean;
  onAcceptStagedReview?: (nextTitle?: string, nextContent?: string) => void;
  onRejectStagedReview?: () => void;
  onOpenStagedReviewSource?: () => void;
  coverImageDataUrl?: string;
  onCoverImageChange: (v: string | undefined) => void;
  imageDataUrls: string[];
  onImagesChange: (v: string[]) => void;
  audioDataUrl?: string;
  onAudioChange: (v: string | undefined) => void;
}

type ArticleEditorMode = 'visual' | 'source';

const LIMITS: Record<ContentType, number> = {
  post: 500,
  article: 50000,
  podcast: 1000,
};

const MODE_META: Record<ArticleEditorMode, { label: string; nextLabel: string }> = {
  visual: { label: 'Visual', nextLabel: 'Source' },
  source: { label: 'Source', nextLabel: 'Visual' },
};

const stripMarkdownExtension = (value: string): string => value.replace(/\.md$/i, '');

export const ContentEditor: React.FC<ContentEditorProps> = ({
  contentType,
  title,
  onTitleChange,
  content,
  onContentChange,
  onRegisterInsertContentHandler,
  activeFileName,
  fileSyncState = 'idle',
  bodyScrollClassName,
  onBodyScroll,
  stagedReview = null,
  stagedReviewMatchesContext = true,
  onAcceptStagedReview,
  onRejectStagedReview,
  onOpenStagedReviewSource,
  coverImageDataUrl,
  onCoverImageChange,
  imageDataUrls,
  onImagesChange,
  audioDataUrl,
  onAudioChange,
}) => {
  const { t } = useI18n();
  const showTitle = contentType === 'post' || contentType === 'article' || contentType === 'podcast';
  const showOptionalPostTitle = contentType === 'post';
  const limit = LIMITS[contentType];
  const currentLength = content.length;
  const nearLimit = currentLength > limit * 0.9;
  const sourceTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const visualInsertHandlerRef = useRef<((text: string) => void) | null>(null);
  const reviewBlockRefs = useRef<Record<string, HTMLElement | null>>({});
  const reviewHoverTimeoutRef = useRef<number | null>(null);
  const [articleMode, setArticleMode] = useState<ArticleEditorMode>('visual');
  const [reviewDecisions, setReviewDecisions] = useState<Record<string, ReviewDecision>>({});
  const [hoveredReviewBlockId, setHoveredReviewBlockId] = useState<string | null>(null);
  const [currentReviewIndex, setCurrentReviewIndex] = useState(0);
  const nextArticleMode: ArticleEditorMode = articleMode === 'visual' ? 'source' : 'visual';
  const showFileNameLabel = Boolean(activeFileName);
  const statusLabel =
    fileSyncState === 'saving'
      ? t('editor.saving')
      : fileSyncState === 'saved'
        ? t('editor.saved')
        : fileSyncState === 'error'
          ? t('editor.saveFailed')
          : '';

  useEffect(() => {
    if (contentType !== 'article') {
      setArticleMode('visual');
    }
  }, [contentType]);

  useEffect(() => {
    setReviewDecisions({});
    setCurrentReviewIndex(0);
  }, [stagedReview?.id]);

  useEffect(() => {
    return () => {
      if (reviewHoverTimeoutRef.current != null) {
        window.clearTimeout(reviewHoverTimeoutRef.current);
      }
    };
  }, []);

  const reviewSourceTitle = stagedReview?.payload.sourceTitle ?? title;
  const reviewSourceContent = stagedReview?.payload.sourceContent ?? content;
  const reviewProposalTitle = stagedReview?.payload.title?.trim() ? stagedReview.payload.title : reviewSourceTitle;
  const reviewProposalContent = stagedReview?.payload.content ?? reviewSourceContent;
  const stagedReviewDiff = stagedReview
    ? buildStagedReviewDiff(
        reviewSourceTitle,
        reviewProposalTitle,
        reviewSourceContent,
        reviewProposalContent,
      )
    : null;
  const mergedReview = stagedReviewDiff
    ? applyStagedReviewDecisions(reviewSourceTitle, reviewSourceContent, stagedReviewDiff, reviewDecisions)
    : null;
  const hasReviewableChanges = Boolean(stagedReviewDiff?.changeBlocks.length);
  const displayTitle =
    stagedReview && stagedReviewMatchesContext && mergedReview && hasReviewableChanges ? mergedReview.title : title;
  const displayContent =
    stagedReview && stagedReviewMatchesContext && mergedReview && hasReviewableChanges ? mergedReview.content : content;
  const reviewReadOnly = Boolean(stagedReview && hasReviewableChanges);
  const reviewTitleChanged = Boolean(
    stagedReview &&
      stagedReview.payload.title?.trim() &&
      stagedReview.payload.title.trim() !== (stagedReview.payload.sourceTitle ?? title).trim()
  );
  const reviewSourceLabel = stagedReview?.payload.sourceFileName?.trim() || activeFileName;
  const acceptedChanges = stagedReviewDiff?.changeBlocks.filter((block) => reviewDecisions[block.id] === 'accepted').length ?? 0;
  const rejectedChanges = stagedReviewDiff?.changeBlocks.filter((block) => reviewDecisions[block.id] === 'rejected').length ?? 0;
  const pendingChanges = stagedReviewDiff?.changeBlocks.length
    ? stagedReviewDiff.changeBlocks.length - acceptedChanges - rejectedChanges
    : 0;
  const reviewChangeBlocks = stagedReviewDiff?.changeBlocks ?? [];
  const activeReviewBlockId = reviewChangeBlocks[currentReviewIndex]?.id ?? null;

  useEffect(() => {
    if (!reviewChangeBlocks.length) {
      if (currentReviewIndex !== 0) setCurrentReviewIndex(0);
      return;
    }
    if (currentReviewIndex >= reviewChangeBlocks.length) {
      setCurrentReviewIndex(reviewChangeBlocks.length - 1);
    }
  }, [currentReviewIndex, reviewChangeBlocks]);

  useEffect(() => {
    if (!activeReviewBlockId) return;
    const node = reviewBlockRefs.current[activeReviewBlockId];
    if (!node) return;
    node.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [activeReviewBlockId]);

  const getNextPendingIndex = (
    fromIndex: number,
    nextDecisions: Record<string, ReviewDecision>,
  ) => {
    if (!reviewChangeBlocks.length) return null;

    for (let offset = 1; offset <= reviewChangeBlocks.length; offset += 1) {
      const candidateIndex = (fromIndex + offset) % reviewChangeBlocks.length;
      const candidate = reviewChangeBlocks[candidateIndex];
      if (!nextDecisions[candidate.id]) {
        return candidateIndex;
      }
    }

    return null;
  };

  const setBlockDecision = (blockId: string, decision: ReviewDecision) => {
    setReviewDecisions((current) => {
      const nextDecisions = { ...current, [blockId]: decision };
      const currentIndex = reviewChangeBlocks.findIndex((block) => block.id === blockId);

      if (currentIndex >= 0) {
        const nextPendingIndex = getNextPendingIndex(currentIndex, nextDecisions);
        if (nextPendingIndex != null) {
          setCurrentReviewIndex(nextPendingIndex);
        }
      }

      setHoveredReviewBlockId(null);
      return nextDecisions;
    });
  };

  const handleApplyAcceptedChanges = () => {
    if (!stagedReview || !mergedReview) return;
    onAcceptStagedReview?.(mergedReview.title, mergedReview.content);
  };

  const handleAcceptAllChanges = () => {
    if (!stagedReview) return;
    onAcceptStagedReview?.(reviewProposalTitle, reviewProposalContent);
  };

  const getReviewDisplayText = (block: ReviewChangeBlock) => {
    const decision = reviewDecisions[block.id];
    if (decision === 'accepted') {
      return block.newText || '[accepted deletion]';
    }
    if (decision === 'rejected') {
      return block.oldText || '[rejected insertion]';
    }
    if (block.oldText.trim()) {
      return block.oldText;
    }
    return '[suggested insertion]';
  };

  const getReviewBlockTone = (block: ReviewChangeBlock): React.CSSProperties => {
    const decision = reviewDecisions[block.id];
    const isActive = block.id === activeReviewBlockId;

    if (decision === 'accepted') {
      return {
        background: 'color-mix(in srgb, var(--c-success) 10%, transparent)',
        boxShadow: isActive
          ? 'inset 0 -1px 0 color-mix(in srgb, var(--c-success) 42%, transparent), 0 0 0 2px color-mix(in srgb, var(--c-link) 26%, transparent)'
          : 'inset 0 -1px 0 color-mix(in srgb, var(--c-success) 42%, transparent)',
      };
    }
    if (decision === 'rejected') {
      return {
        background: 'color-mix(in srgb, var(--c-danger) 8%, transparent)',
        boxShadow: isActive
          ? 'inset 0 -1px 0 color-mix(in srgb, var(--c-danger) 32%, transparent), 0 0 0 2px color-mix(in srgb, var(--c-link) 26%, transparent)'
          : 'inset 0 -1px 0 color-mix(in srgb, var(--c-danger) 32%, transparent)',
      };
    }
    return {
      background: isActive
        ? 'color-mix(in srgb, var(--c-link) 13%, transparent)'
        : 'color-mix(in srgb, var(--c-link) 10%, transparent)',
      boxShadow: isActive
        ? 'inset 0 -1px 0 color-mix(in srgb, var(--c-link) 40%, transparent), 0 0 0 2px color-mix(in srgb, var(--c-link) 22%, transparent)'
        : 'inset 0 -1px 0 color-mix(in srgb, var(--c-link) 40%, transparent)',
    };
  };

  const keepReviewPopoverOpen = (blockId: string) => {
    if (reviewHoverTimeoutRef.current != null) {
      window.clearTimeout(reviewHoverTimeoutRef.current);
      reviewHoverTimeoutRef.current = null;
    }
    setHoveredReviewBlockId(blockId);
  };

  const scheduleReviewPopoverClose = (blockId: string) => {
    if (reviewHoverTimeoutRef.current != null) {
      window.clearTimeout(reviewHoverTimeoutRef.current);
    }
    reviewHoverTimeoutRef.current = window.setTimeout(() => {
      setHoveredReviewBlockId((current) => (current === blockId ? null : current));
      reviewHoverTimeoutRef.current = null;
    }, 120);
  };

  const renderReviewActionButton = (
    blockId: string,
    nextDecision: ReviewDecision,
    active: boolean,
  ) => (
    <button
      type="button"
      aria-label={nextDecision === 'accepted' ? 'Accept this change' : 'Reject this change'}
      onClick={() => setBlockDecision(blockId, nextDecision)}
      style={{
        minWidth: 54,
        height: 30,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 999,
        border: '1px solid color-mix(in srgb, var(--c-border) 78%, transparent)',
        background: active
          ? nextDecision === 'accepted'
            ? 'var(--c-success)'
            : 'var(--c-danger)'
          : 'var(--c-canvas)',
        color: active ? '#fff' : nextDecision === 'accepted' ? 'var(--c-success)' : 'var(--c-danger)',
        cursor: 'pointer',
        fontSize: 12,
        fontWeight: 600,
        padding: '0 12px',
      }}
    >
      {nextDecision === 'accepted' ? t('editor.accept') : t('editor.reject')}
    </button>
  );

  const renderHoverReviewPopover = (block: ReviewChangeBlock, label: string) => {
    const decision = reviewDecisions[block.id];
    const suggestionText = block.newText.trim()
      ? block.newText
      : block.oldText.trim()
        ? 'Suggested removal.'
        : 'Suggested insertion here.';

    return (
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 'calc(100% + 8px)',
          zIndex: 6,
          width: 'min(360px, 80vw)',
          padding: '10px 12px',
          borderRadius: 12,
          background: 'color-mix(in srgb, var(--c-surface) 98%, white)',
          border: '1px solid color-mix(in srgb, var(--c-border) 78%, transparent)',
          boxShadow: '0 12px 28px rgba(0,0,0,0.12)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
        onMouseEnter={() => keepReviewPopoverOpen(block.id)}
        onMouseLeave={() => scheduleReviewPopoverClose(block.id)}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--c-fg-muted)', letterSpacing: '0.02em' }}>
            {label}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {renderReviewActionButton(block.id, 'accepted', decision === 'accepted')}
            {renderReviewActionButton(block.id, 'rejected', decision === 'rejected')}
          </div>
        </div>
        <div style={{ fontSize: 12.5, lineHeight: 1.7, color: 'var(--c-fg)', whiteSpace: 'pre-wrap' }}>
          {suggestionText}
        </div>
      </div>
    );
  };

  const renderInlineReviewSentence = (block: ReviewChangeBlock, label: string) => {
    const isInsertion = !block.oldText.trim() && block.newText.trim().length > 0;
    const isActive = activeReviewBlockId === block.id;
    const displayText = getReviewDisplayText(block);

    return (
      <span
        key={block.id}
        ref={(node) => {
          reviewBlockRefs.current[block.id] = node;
        }}
        style={{ position: 'relative', display: 'inline' }}
        onMouseEnter={() => keepReviewPopoverOpen(block.id)}
        onMouseLeave={() => scheduleReviewPopoverClose(block.id)}
      >
        <span
          style={{
            display: 'inline',
            whiteSpace: 'pre-wrap',
            borderRadius: 8,
            padding: isInsertion ? '1px 6px' : '1px 3px',
            cursor: 'pointer',
            transition: 'background 0.16s ease, box-shadow 0.16s ease',
            ...getReviewBlockTone(block),
          }}
        >
          {isInsertion ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--c-fg-muted)' }}>
              <LightbulbIcon size={12} />
              <span>{displayText}</span>
            </span>
          ) : (
            displayText
          )}
        </span>
        {isActive && renderHoverReviewPopover(block, label)}
      </span>
    );
  };

  const stepReviewIndex = (delta: number) => {
    if (!reviewChangeBlocks.length) return;
    const nextIndex = (currentReviewIndex + delta + reviewChangeBlocks.length) % reviewChangeBlocks.length;
    setCurrentReviewIndex(nextIndex);
  };

  const renderReviewNavigator = () => {
    if (!reviewChangeBlocks.length) return null;

    const currentBlock = reviewChangeBlocks[currentReviewIndex];
    const currentDecision = currentBlock ? reviewDecisions[currentBlock.id] : undefined;

    const navButtonStyle: React.CSSProperties = {
      width: 28,
      height: 28,
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      border: 'none',
      background: 'transparent',
      color: 'var(--c-fg)',
      cursor: 'pointer',
      borderRadius: 8,
      fontSize: 15,
      fontWeight: 700,
    };

    return (
      <div
        style={{
          position: 'sticky',
          top: 12,
          zIndex: 5,
          alignSelf: 'flex-end',
          marginBottom: 10,
          padding: 8,
          borderRadius: 18,
          border: '1px solid color-mix(in srgb, var(--c-border) 80%, transparent)',
          background: 'color-mix(in srgb, var(--c-canvas) 92%, white)',
          boxShadow: '0 12px 24px rgba(15, 23, 42, 0.08)',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          backdropFilter: 'blur(12px)',
        }}
      >
        <button
          type="button"
          aria-label="Previous change"
          onClick={() => stepReviewIndex(-1)}
          style={navButtonStyle}
        >
          ↑
        </button>
        <div
          style={{
            minWidth: 44,
            textAlign: 'center',
            fontSize: 12.5,
            fontWeight: 700,
            color: 'var(--c-fg-muted)',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {currentReviewIndex + 1}/{reviewChangeBlocks.length}
        </div>
        <button
          type="button"
          aria-label="Next change"
          onClick={() => stepReviewIndex(1)}
          style={navButtonStyle}
        >
          ↓
        </button>
        <div style={{ width: 1, height: 24, background: 'color-mix(in srgb, var(--c-border) 70%, transparent)', margin: '0 2px' }} />
        <button
          type="button"
          aria-label="Accept current change"
          onClick={() => currentBlock && setBlockDecision(currentBlock.id, 'accepted')}
          style={{
            ...navButtonStyle,
            width: 34,
            color: currentDecision === 'accepted' ? '#16A34A' : 'var(--c-success)',
            background: currentDecision === 'accepted' ? 'rgba(34, 197, 94, 0.14)' : 'transparent',
          }}
        >
          ✓
        </button>
        <button
          type="button"
          aria-label="Reject current change"
          onClick={() => currentBlock && setBlockDecision(currentBlock.id, 'rejected')}
          style={{
            ...navButtonStyle,
            width: 34,
            color: currentDecision === 'rejected' ? '#DC2626' : 'var(--c-danger)',
            background: currentDecision === 'rejected' ? 'rgba(239, 68, 68, 0.14)' : 'transparent',
          }}
        >
          ×
        </button>
      </div>
    );
  };

  const renderInlineReviewFlow = () => (
    <div
      style={{
        minHeight: contentType === 'article' ? 360 : 220,
        padding: '16px 18px 18px',
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
        background: 'transparent',
      }}
    >
      {renderReviewNavigator()}
      {stagedReviewDiff?.titleBlock && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
            paddingBottom: 10,
            borderBottom: '1px solid var(--c-border-subtle)',
          }}
        >
          <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--c-fg-muted)', letterSpacing: '0.02em' }}>
            {t('editor.titleSuggestion')}
          </span>
          {renderInlineReviewSentence(stagedReviewDiff.titleBlock, t('editor.suggestedTitle'))}
        </div>
      )}

      <div style={{ fontSize: 13.5, lineHeight: 1.95, color: 'var(--c-fg)', whiteSpace: 'pre-wrap' }}>
        {stagedReviewDiff?.contentBlocks.map((block) =>
          block.kind === 'unchanged' ? (
            <span key={block.id} style={{ whiteSpace: 'pre-wrap' }}>
              {block.text}
            </span>
          ) : (
            renderInlineReviewSentence(block, 'Suggested revision')
          ),
        )}
        {!stagedReviewDiff?.changeBlocks.length && displayContent}
      </div>
    </div>
  );

  const handleSourceKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (reviewReadOnly) return;
    const metaOrCtrl = /Mac|iPhone|iPad/.test(navigator.platform) ? event.metaKey : event.ctrlKey;
    if (!metaOrCtrl) return;

    const textarea = sourceTextareaRef.current;
    if (!textarea) return;

    const selection = {
      start: textarea.selectionStart,
      end: textarea.selectionEnd,
    };

    if (event.key.toLowerCase() === 'b') {
      event.preventDefault();
      const next = applyInlineMarkdownFormat(content, selection, 'bold');
      onContentChange(next.value);
      requestAnimationFrame(() => textarea.setSelectionRange(next.selection.start, next.selection.end));
      return;
    }

    if (event.key.toLowerCase() === 'i') {
      event.preventDefault();
      const next = applyInlineMarkdownFormat(content, selection, 'italic');
      onContentChange(next.value);
      requestAnimationFrame(() => textarea.setSelectionRange(next.selection.start, next.selection.end));
      return;
    }

    if (event.key.toLowerCase() === 'k') {
      event.preventDefault();
      const href = window.prompt('Enter link URL', 'https://');
      if (!href) return;
      const next = applyInlineMarkdownFormat(content, selection, 'link', href);
      onContentChange(next.value);
      requestAnimationFrame(() => textarea.setSelectionRange(next.selection.start, next.selection.end));
    }
  };

  useEffect(() => {
    const insertAtCursor = (text: string) => {
      if (!text || stagedReview) return;

      if (contentType === 'article' && articleMode === 'visual' && visualInsertHandlerRef.current) {
        visualInsertHandlerRef.current(text);
        return;
      }

      const textarea = sourceTextareaRef.current;
      const start = textarea ? textarea.selectionStart : content.length;
      const end = textarea ? textarea.selectionEnd : content.length;
      const nextContent = `${content.slice(0, start)}${text}${content.slice(end)}`;
      const nextCursor = start + text.length;

      onContentChange(nextContent);

      if (!textarea) return;
      requestAnimationFrame(() => {
        textarea.focus();
        textarea.setSelectionRange(nextCursor, nextCursor);
      });
    };

    onRegisterInsertContentHandler?.(insertAtCursor);
    return () => onRegisterInsertContentHandler?.(null);
  }, [articleMode, content, contentType, onContentChange, onRegisterInsertContentHandler, stagedReview]);

  const renderEditorBody = () => {
    if (stagedReview && hasReviewableChanges) {
      if (!stagedReviewMatchesContext) {
        return (
          <div
            style={{
              minHeight: contentType === 'article' ? 360 : 220,
              padding: '18px',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              background: 'transparent',
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--c-fg-muted)', letterSpacing: '0.02em' }}>
              {t('editor.otherFileDraft')}
            </div>
            <div style={{ fontSize: 13, lineHeight: 1.7, color: 'var(--c-fg-muted)', maxWidth: 560 }}>
              {t('editor.otherFileDraftDesc', { label: reviewSourceLabel || 'source draft' })}
            </div>
            {(onOpenStagedReviewSource || onRejectStagedReview) && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                {onOpenStagedReviewSource && (
                  <button
                    type="button"
                    onClick={onOpenStagedReviewSource}
                    style={{
                      width: 'fit-content',
                      border: '1px solid var(--c-border)',
                      cursor: 'pointer',
                      borderRadius: 999,
                      padding: '7px 12px',
                      fontSize: 12,
                      fontWeight: 600,
                      background: 'var(--c-canvas)',
                      color: 'var(--c-fg)',
                    }}
                  >
                    {t('editor.openSourceFile')}
                  </button>
                )}
                {onRejectStagedReview && (
                  <button
                    type="button"
                    onClick={onRejectStagedReview}
                    style={{
                      width: 'fit-content',
                      border: '1px solid var(--c-border)',
                      cursor: 'pointer',
                      borderRadius: 999,
                      padding: '7px 12px',
                      fontSize: 12,
                      fontWeight: 600,
                      background: 'transparent',
                      color: 'var(--c-fg-muted)',
                    }}
                  >
                    {t('editor.reject')}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      }

      return renderInlineReviewFlow();
    }

    if (contentType === 'article' && articleMode === 'visual') {
      return (
        <VisualMarkdownEditor
          content={content}
          onChange={onContentChange}
          onRegisterInsertTextHandler={(handler) => {
            visualInsertHandlerRef.current = handler;
          }}
          placeholder={t('editor.bodyPlaceholder')}
        />
      );
    }

    return (
      <textarea
        ref={sourceTextareaRef}
        value={content}
        onChange={(e) => onContentChange(e.target.value)}
        onKeyDown={handleSourceKeyDown}
        placeholder={contentType === 'article' ? t('editor.articlePlaceholder') : t('editor.postPlaceholder')}
        rows={contentType === 'article' ? 14 : 8}
        style={{
          position: 'relative',
          zIndex: 1,
          width: '100%',
          minHeight: contentType === 'article' ? 360 : 220,
          padding: '14px 18px 18px',
          background: 'transparent',
          border: 'none',
          color: 'var(--c-fg)',
          fontSize: 14,
          caretColor: 'var(--c-fg)',
          lineHeight: 1.7,
          resize: 'vertical',
          outline: 'none',
          fontFamily:
            contentType === 'article'
              ? "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace"
              : 'inherit',
        }}
      />
    );
  };

  return (
    <div
      style={{
        background: 'var(--c-panel)',
        border: '1px solid var(--c-border)',
        borderRadius: 12,
        overflow: 'hidden',
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {showTitle && (
        <div>
          <div
            style={{
              display: 'flex',
              alignItems: showOptionalPostTitle ? 'flex-start' : 'center',
              gap: 12,
              padding: '8px 18px 10px',
              borderBottom: '1px solid var(--c-border-subtle)',
            }}
          >
            <div style={{ minWidth: 0, flex: 1 }}>
              {showOptionalPostTitle ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {showFileNameLabel && (
                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        color: 'var(--c-fg-subtle)',
                        lineHeight: 1.3,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {activeFileName}
                    </div>
                  )}
                  <input
                    type="text"
                    value={displayTitle}
                    onChange={(e) => onTitleChange(e.target.value)}
                    readOnly={reviewReadOnly}
                    placeholder={t('editor.optionalTitle')}
                    style={{
                      width: '100%',
                      padding: 0,
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--c-fg)',
                    fontSize: 16,
                    fontWeight: 600,
                    outline: 'none',
                    opacity: reviewReadOnly ? 0.92 : 1,
                    cursor: reviewReadOnly ? 'not-allowed' : 'text',
                  }}
                />
              </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {showFileNameLabel && (
                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        color: 'var(--c-fg-subtle)',
                        lineHeight: 1.3,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {activeFileName}
                    </div>
                  )}
                  <input
                    type="text"
                    value={displayTitle}
                    onChange={(e) => onTitleChange(e.target.value)}
                    readOnly={reviewReadOnly}
                    placeholder={t('editor.title')}
                    style={{
                      width: '100%',
                      padding: 0,
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--c-fg)',
                    fontSize: 18,
                    fontWeight: 600,
                    outline: 'none',
                    opacity: reviewReadOnly ? 0.92 : 1,
                    cursor: reviewReadOnly ? 'not-allowed' : 'text',
                  }}
                />
              </div>
              )}
            </div>
            {statusLabel && (
              <span
                style={{
                  flexShrink: 0,
                  fontSize: 11,
                  color:
                    fileSyncState === 'error'
                      ? 'var(--c-danger)'
                      : fileSyncState === 'saving'
                        ? 'var(--c-fg-muted)'
                        : 'var(--c-fg-subtle)',
                }}
              >
                {statusLabel}
              </span>
            )}
          </div>
        </div>
      )}

      {stagedReview && stagedReviewMatchesContext && hasReviewableChanges && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '8px 14px',
            borderBottom: '1px solid var(--c-border-subtle)',
            background: 'color-mix(in srgb, var(--c-canvas) 92%, var(--c-surface))',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--c-fg-muted)', letterSpacing: '0.02em' }}>
              {t('editor.reviewing')}
            </span>
            {reviewSourceLabel && (
              <span
                style={{
                  fontSize: 11.5,
                  color: 'var(--c-fg-muted)',
                  padding: '4px 8px',
                  borderRadius: 999,
                  background: 'color-mix(in srgb, var(--c-canvas) 90%, transparent)',
                }}
              >
                {t('editor.source', { label: reviewSourceLabel })}
              </span>
            )}
            {reviewTitleChanged && (
              <span
                style={{
                  fontSize: 11.5,
                  color: 'var(--c-fg-muted)',
                  padding: '4px 8px',
                  borderRadius: 999,
                  background: 'color-mix(in srgb, var(--c-canvas) 90%, transparent)',
                }}
              >
                {t('editor.titleChanged')}
              </span>
            )}
          </div>

          <div
            style={{
              flexBasis: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '8px 12px',
              borderRadius: 999,
              border: '1px solid color-mix(in srgb, var(--c-border) 78%, transparent)',
              background: 'color-mix(in srgb, var(--c-link) 5%, var(--c-canvas))',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, flex: '1 1 320px' }}>
              <div
                style={{
                  width: 16,
                  height: 16,
                  flexShrink: 0,
                  color: 'var(--c-link)',
                }}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="5" y="11" width="14" height="9" rx="2" />
                  <path d="M8 11V8a4 4 0 0 1 8 0v3" />
                </svg>
              </div>
              <div
                style={{
                  fontSize: 12.5,
                  color: 'var(--c-fg-muted)',
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: 6,
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ fontWeight: 700, color: 'var(--c-fg)' }}>
                  {t('editor.reviewLockedTitle')}
                </span>
                <span>
                  {t('editor.reviewLockedDesc')}
                </span>
              </div>
            </div>
            <div
              style={{
                flexShrink: 0,
                fontSize: 11.5,
                fontWeight: 600,
                color: 'var(--c-fg-subtle)',
                padding: '4px 8px',
                borderRadius: 999,
                background: 'color-mix(in srgb, var(--c-canvas) 92%, transparent)',
              }}
            >
              {t('editor.pendingChanges', { count: pendingChanges })}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={onRejectStagedReview}
              style={{
                border: '1px solid var(--c-border)',
                cursor: 'pointer',
                borderRadius: 10,
                padding: '8px 12px',
                fontSize: 12.5,
                fontWeight: 600,
                background: 'var(--c-canvas)',
                color: 'var(--c-fg)',
              }}
            >
              {t('editor.rejectAll')}
            </button>
            <button
              type="button"
              onClick={handleAcceptAllChanges}
              style={{
                border: '1px solid #18181B',
                cursor: 'pointer',
                borderRadius: 10,
                padding: '8px 12px',
                fontSize: 12.5,
                fontWeight: 600,
                background: 'var(--c-canvas)',
                color: 'var(--c-fg)',
              }}
            >
              {t('editor.acceptAll')}
            </button>
            <button
              type="button"
              disabled={acceptedChanges === 0}
              onClick={handleApplyAcceptedChanges}
              style={{
                border: '1px solid #18181B',
                cursor: acceptedChanges > 0 ? 'pointer' : 'default',
                borderRadius: 10,
                padding: '8px 12px',
                fontSize: 12.5,
                fontWeight: 600,
                background: acceptedChanges > 0 ? '#18181B' : 'var(--c-elevated)',
                color: acceptedChanges > 0 ? '#fff' : 'var(--c-fg-subtle)',
              }}
            >
              {t('editor.applyAccepted')}
            </button>
          </div>
        </div>
      )}

      <div
        className={bodyScrollClassName}
        onScroll={onBodyScroll}
        style={{ flex: 1, minHeight: 0, overflowY: 'auto', scrollbarGutter: 'stable' }}
      >
        {renderEditorBody()}
      </div>

      <div
        style={{
          flexShrink: 0,
          padding: '10px 14px',
          borderTop: '1px solid var(--c-border-subtle)',
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 12,
            flexWrap: 'wrap',
            flex: '1 1 auto',
          }}
        >
          {contentType === 'article' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--c-fg-muted)' }}>{t('editor.cover')}</div>
              <MediaUploader
                type="image"
                dataUrls={coverImageDataUrl ? [coverImageDataUrl] : []}
                onChange={(urls) => onCoverImageChange(urls[0])}
                maxCount={1}
                emptyLabel={t('editor.coverEmpty')}
              />
            </div>
          )}
          {contentType !== 'podcast' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--c-fg-muted)' }}>
                {contentType === 'article' ? t('editor.images') : t('editor.images')}
              </div>
              <MediaUploader
                type="image"
                dataUrls={imageDataUrls}
                onChange={onImagesChange}
                maxCount={9}
              />
            </div>
          )}
          {contentType === 'podcast' && (
            <MediaUploader
              type="audio"
              dataUrls={audioDataUrl ? [audioDataUrl] : []}
              onChange={(urls) => onAudioChange(urls[0])}
              maxCount={1}
            />
          )}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            marginLeft: 'auto',
          }}
        >
          <span
            style={{
              fontSize: 11,
              fontVariantNumeric: 'tabular-nums',
              color: nearLimit ? 'var(--c-danger)' : 'var(--c-fg-subtle)',
              background: 'color-mix(in srgb, var(--c-surface) 84%, transparent)',
              padding: '2px 6px',
              borderRadius: 999,
            }}
          >
            {currentLength.toLocaleString()}
          </span>

          {contentType === 'article' && (
            <button
              type="button"
              onClick={() => setArticleMode(nextArticleMode)}
              title={t('editor.switchTo', { label: MODE_META[articleMode].nextLabel })}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                minHeight: 28,
                padding: '0 8px',
                background: 'transparent',
                border: 'none',
                borderRadius: 8,
                color: 'var(--c-fg-muted)',
                cursor: 'pointer',
                transition: 'background .14s ease, color .14s ease',
              }}
              onMouseEnter={(event) => {
                event.currentTarget.style.background = 'var(--c-elevated)';
                event.currentTarget.style.color = 'var(--c-fg)';
              }}
              onMouseLeave={(event) => {
                event.currentTarget.style.background = 'transparent';
                event.currentTarget.style.color = 'var(--c-fg-muted)';
              }}
            >
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 16,
                  height: 16,
                  color: 'currentColor',
                  flexShrink: 0,
                }}
              >
                {articleMode === 'visual' ? (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12Z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                ) : (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m18 16 4-4-4-4" />
                    <path d="m6 8-4 4 4 4" />
                    <path d="m14.5 4-5 16" />
                  </svg>
                )}
              </span>
              <span style={{ fontSize: 12, fontWeight: 500, letterSpacing: '0.01em' }}>
                {MODE_META[articleMode].label}
              </span>
              <span style={{ color: 'var(--c-fg-subtle)', display: 'inline-flex', alignItems: 'center' }}>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
