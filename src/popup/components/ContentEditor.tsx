import React, { useEffect, useRef, useState } from 'react';
import type { ContentType } from '@/shared/types';
import { MediaUploader } from './MediaUploader';
import { VisualMarkdownEditor } from './VisualMarkdownEditor';
import { applyInlineMarkdownFormat } from '../lib/markdownInline';
import type { FileSyncState } from '../hooks/useFileTree';

interface ContentEditorProps {
  contentType: ContentType;
  title: string;
  onTitleChange: (v: string) => void;
  content: string;
  onContentChange: (v: string) => void;
  activeFileName?: string;
  fileSyncState?: FileSyncState;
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

export const ContentEditor: React.FC<ContentEditorProps> = ({
  contentType,
  title,
  onTitleChange,
  content,
  onContentChange,
  activeFileName,
  fileSyncState = 'idle',
  coverImageDataUrl,
  onCoverImageChange,
  imageDataUrls,
  onImagesChange,
  audioDataUrl,
  onAudioChange,
}) => {
  const showTitle = contentType === 'article' || contentType === 'podcast';
  const limit = LIMITS[contentType];
  const currentLength = content.length;
  const nearLimit = currentLength > limit * 0.9;
  const sourceTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [articleMode, setArticleMode] = useState<ArticleEditorMode>('visual');
  const nextArticleMode: ArticleEditorMode = articleMode === 'visual' ? 'source' : 'visual';

  useEffect(() => {
    if (contentType !== 'article') {
      setArticleMode('visual');
    }
  }, [contentType]);

  const handleSourceKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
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
      const href = window.prompt('输入链接地址', 'https://');
      if (!href) return;
      const next = applyInlineMarkdownFormat(content, selection, 'link', href);
      onContentChange(next.value);
      requestAnimationFrame(() => textarea.setSelectionRange(next.selection.start, next.selection.end));
    }
  };

  const renderEditorBody = () => {
    if (contentType === 'article' && articleMode === 'visual') {
      return (
        <VisualMarkdownEditor
          content={content}
          onChange={onContentChange}
          placeholder="输入正文，或者输入 / 调出块命令"
        />
      );
    }

    return (
      <textarea
        ref={sourceTextareaRef}
        value={content}
        onChange={(e) => onContentChange(e.target.value)}
        onKeyDown={handleSourceKeyDown}
        placeholder={contentType === 'article' ? '输入文章正文...' : '有什么想分享的？'}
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
        background: 'var(--c-surface)',
        border: '1px solid var(--c-border)',
        borderRadius: 12,
        overflow: 'hidden',
      }}
    >
      {showTitle && (
        <div>
          {activeFileName && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '10px 18px 0',
              }}
            >
              <span
                style={{
                  fontSize: 11,
                  color: 'var(--c-fg-subtle)',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                }}
              >
                {activeFileName}
              </span>
              <span
                style={{
                  fontSize: 11,
                  color:
                    fileSyncState === 'error'
                      ? 'var(--c-danger)'
                      : fileSyncState === 'saving'
                        ? 'var(--c-fg-muted)'
                        : 'var(--c-fg-subtle)',
                }}
              >
                {fileSyncState === 'saving'
                  ? '保存中...'
                  : fileSyncState === 'saved'
                    ? '已保存'
                    : fileSyncState === 'error'
                      ? '保存失败'
                      : ''}
              </span>
            </div>
          )}
          <input
            type="text"
            value={title}
            onChange={(e) => onTitleChange(e.target.value)}
            placeholder="输入标题..."
            style={{
              width: '100%',
              padding: activeFileName ? '10px 18px 14px' : '14px 18px',
              background: 'transparent',
              border: 'none',
              borderBottom: '1px solid var(--c-border-subtle)',
              color: 'var(--c-fg)',
              fontSize: 15,
              fontWeight: 600,
              outline: 'none',
            }}
          />
        </div>
      )}

      <div>
        {renderEditorBody()}
      </div>

      <div
        style={{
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
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--c-fg-muted)' }}>封面</div>
              <MediaUploader
                type="image"
                dataUrls={coverImageDataUrl ? [coverImageDataUrl] : []}
                onChange={(urls) => onCoverImageChange(urls[0])}
                maxCount={1}
                emptyLabel="封面"
              />
            </div>
          )}
          {contentType !== 'podcast' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--c-fg-muted)' }}>
                {contentType === 'article' ? '正文图片' : '图片'}
              </div>
              <MediaUploader type="image" dataUrls={imageDataUrls} onChange={onImagesChange} maxCount={9} />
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
              title={`切换到 ${MODE_META[articleMode].nextLabel}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                minHeight: 34,
                padding: '0 12px',
                background: 'color-mix(in srgb, var(--c-canvas) 84%, var(--c-surface))',
                border: '1px solid var(--c-border)',
                borderRadius: 999,
                color: 'var(--c-fg)',
                cursor: 'pointer',
                boxShadow: '0 1px 0 color-mix(in srgb, var(--c-canvas) 50%, transparent)',
              }}
            >
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 18,
                  height: 18,
                  borderRadius: 999,
                  background: 'var(--c-elevated)',
                  color: 'var(--c-fg-muted)',
                  flexShrink: 0,
                }}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M7 7h10" />
                  <path d="M7 12h6" />
                  <path d="M17 17H7" />
                </svg>
              </span>
              <span style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.01em' }}>
                {MODE_META[articleMode].label}
              </span>
              <span style={{ color: 'var(--c-fg-subtle)', display: 'inline-flex', alignItems: 'center' }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h14" />
                  <path d="m13 6 6 6-6 6" />
                </svg>
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
