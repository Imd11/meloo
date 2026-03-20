import React, { useEffect, useMemo, useRef } from 'react';
import type { ContentType } from '@/shared/types';
import TurndownService from 'turndown';
import { MediaUploader } from './MediaUploader';
import { MarkdownPreview, renderMarkdownPreviewHtml } from './MarkdownPreview';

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
  markdownPreview?: boolean;
}

const LIMITS: Record<ContentType, number> = {
  post: 500,
  article: 50000,
  podcast: 1000,
};

export const ContentEditor: React.FC<ContentEditorProps> = ({
  contentType, title, onTitleChange,
  content, onContentChange,
  coverImageDataUrl, onCoverImageChange,
  imageDataUrls, onImagesChange,
  audioDataUrl, onAudioChange,
  markdownPreview = false,
}) => {
  const richEditorRef = useRef<HTMLDivElement>(null);
  const showTitle = contentType === 'article' || contentType === 'podcast';
  const limit = LIMITS[contentType];
  const remaining = limit - content.length;
  const nearLimit = remaining < limit * 0.1;
  const showRichPreviewEditor = contentType === 'article' && markdownPreview;
  const turndown = useMemo(() => {
    const service = new TurndownService({
      headingStyle: 'atx',
      bulletListMarker: '-',
      codeBlockStyle: 'fenced',
    });
    return service;
  }, []);

  useEffect(() => {
    if (!showRichPreviewEditor) return;

    const editor = richEditorRef.current;
    if (!editor) return;
    if (document.activeElement === editor) return;

    const html = renderMarkdownPreviewHtml(content);
    if (editor.innerHTML !== html) {
      editor.innerHTML = html;
    }
  }, [content, showRichPreviewEditor]);

  return (
    <div style={{
      background: 'var(--c-surface)',
      border: '1px solid var(--c-border)',
      borderRadius: 12,
      overflow: 'hidden',
    }}>
      {showTitle && (
        <input
          type="text"
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
          placeholder="输入标题..."
          style={{
            width: '100%', padding: '14px 18px',
            background: 'transparent', border: 'none',
            borderBottom: '1px solid var(--c-border-subtle)',
            color: 'var(--c-fg)', fontSize: 15, fontWeight: 600,
            outline: 'none',
          }}
        />
      )}

      <div style={{ position: 'relative' }}>
        {showRichPreviewEditor ? (
          <div style={{ position: 'relative', minHeight: 320 }}>
            <div style={{
              padding: '10px 18px 0',
              fontSize: 12,
              color: 'var(--c-fg-subtle)',
            }}>
              预览常驻显示，当前为所见即所得编辑
            </div>
            {content.trim().length === 0 && (
              <div style={{
                position: 'absolute',
                top: 42,
                left: 18,
                right: 18,
                color: 'var(--c-fg-subtle)',
                fontSize: 14,
                pointerEvents: 'none',
              }}>
                输入文章正文...
              </div>
            )}
            <div
              ref={richEditorRef}
              className="cs-md"
              contentEditable
              suppressContentEditableWarning
              onClick={(e) => {
                const target = e.target as HTMLElement | null;
                const link = target?.closest('a') as HTMLAnchorElement | null;
                if (!link) return;
                if (!(e.metaKey || e.ctrlKey)) return;

                e.preventDefault();
                e.stopPropagation();
                window.open(link.href, '_blank', 'noopener,noreferrer');
              }}
              onInput={(e) => {
                const html = (e.currentTarget as HTMLDivElement).innerHTML;
                onContentChange(turndown.turndown(html));
              }}
              style={{
                minHeight: 320,
                outline: 'none',
              }}
            />
          </div>
        ) : (
          <textarea
            value={content}
            onChange={(e) => onContentChange(e.target.value)}
            placeholder={contentType === 'article' ? '输入文章正文...' : '有什么想分享的？'}
            rows={contentType === 'article' ? 14 : 8}
            style={{
              position: 'relative',
              zIndex: 1,
              width: '100%', padding: '14px 18px',
              background: 'transparent', border: 'none',
              color: 'var(--c-fg)', fontSize: 14,
              caretColor: 'var(--c-fg)',
              lineHeight: 1.7, resize: 'vertical', outline: 'none',
              fontFamily: 'inherit',
            }}
          />
        )}
        {!showRichPreviewEditor && (
          <>
            <span style={{
              position: 'absolute', bottom: 10, right: 14,
              fontSize: 11, fontVariantNumeric: 'tabular-nums',
              pointerEvents: 'none',
              color: nearLimit ? 'var(--c-danger)' : 'var(--c-fg-subtle)',
            }}>
              {remaining.toLocaleString()}
            </span>
          </>
        )}
        {showRichPreviewEditor && (
          <span style={{
            position: 'absolute', bottom: 10, right: 14,
            zIndex: 1,
            fontSize: 11, fontVariantNumeric: 'tabular-nums',
            pointerEvents: 'none',
            color: nearLimit ? 'var(--c-danger)' : 'var(--c-fg-subtle)',
            background: 'color-mix(in srgb, var(--c-surface) 80%, transparent)',
            padding: '2px 6px',
            borderRadius: 999,
          }}>
            {remaining.toLocaleString()}
          </span>
        )}
      </div>

      {/* Media bar */}
      <div style={{
        padding: '10px 14px',
        borderTop: '1px solid var(--c-border-subtle)',
        display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap',
      }}>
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
            <MediaUploader type="image" dataUrls={imageDataUrls}
              onChange={onImagesChange} maxCount={9} />
          </div>
        )}
        {contentType === 'podcast' && (
          <MediaUploader type="audio"
            dataUrls={audioDataUrl ? [audioDataUrl] : []}
            onChange={(urls) => onAudioChange(urls[0])} maxCount={1} />
        )}
      </div>
    </div>
  );
};
