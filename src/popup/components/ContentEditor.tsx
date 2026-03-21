import React, { useEffect, useRef, useState } from 'react';
import type { ContentType } from '@/shared/types';
import { MediaUploader } from './MediaUploader';
import { VisualMarkdownEditor } from './VisualMarkdownEditor';
import { applyInlineMarkdownFormat } from '../lib/markdownInline';

interface ContentEditorProps {
  contentType: ContentType;
  title: string;
  onTitleChange: (v: string) => void;
  content: string;
  onContentChange: (v: string) => void;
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

const MODE_OPTIONS: Array<{ value: ArticleEditorMode; label: string; description: string }> = [
  { value: 'visual', label: 'Visual', description: '块视图编辑' },
  { value: 'source', label: 'Source', description: 'Markdown 源码' },
];

export const ContentEditor: React.FC<ContentEditorProps> = ({
  contentType,
  title,
  onTitleChange,
  content,
  onContentChange,
  coverImageDataUrl,
  onCoverImageChange,
  imageDataUrls,
  onImagesChange,
  audioDataUrl,
  onAudioChange,
}) => {
  const showTitle = contentType === 'article' || contentType === 'podcast';
  const limit = LIMITS[contentType];
  const remaining = limit - content.length;
  const nearLimit = remaining < limit * 0.1;
  const sourceTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [articleMode, setArticleMode] = useState<ArticleEditorMode>('visual');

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
          padding: '14px 18px 52px',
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
        <input
          type="text"
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
          placeholder="输入标题..."
          style={{
            width: '100%',
            padding: '14px 18px',
            background: 'transparent',
            border: 'none',
            borderBottom: '1px solid var(--c-border-subtle)',
            color: 'var(--c-fg)',
            fontSize: 15,
            fontWeight: 600,
            outline: 'none',
          }}
        />
      )}

      <div style={{ position: 'relative' }}>
        {renderEditorBody()}

        <div
          style={{
            position: 'absolute',
            right: 14,
            bottom: 10,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            zIndex: 4,
          }}
        >
          <span
            style={{
              fontSize: 11,
              fontVariantNumeric: 'tabular-nums',
              pointerEvents: 'none',
              color: nearLimit ? 'var(--c-danger)' : 'var(--c-fg-subtle)',
              background: 'color-mix(in srgb, var(--c-surface) 84%, transparent)',
              padding: '2px 6px',
              borderRadius: 999,
            }}
          >
            {remaining.toLocaleString()}
          </span>

          {contentType === 'article' && (
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: 4,
                background: 'color-mix(in srgb, var(--c-surface) 90%, var(--c-elevated))',
                border: '1px solid var(--c-border)',
                borderRadius: 999,
                boxShadow: '0 8px 24px var(--c-shadow-sm)',
              }}
            >
              {MODE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setArticleMode(option.value)}
                  title={option.description}
                  style={{
                    border: 'none',
                    borderRadius: 999,
                    background: articleMode === option.value ? 'var(--c-accent)' : 'transparent',
                    color: articleMode === option.value ? '#fff' : 'var(--c-fg-muted)',
                    padding: '6px 12px',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div
        style={{
          padding: '10px 14px',
          borderTop: '1px solid var(--c-border-subtle)',
          display: 'flex',
          alignItems: 'flex-start',
          gap: 12,
          flexWrap: 'wrap',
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
    </div>
  );
};
