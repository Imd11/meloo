import React, { useState } from 'react';
import { fetchArticle, articleToMarkdown } from '@/utils/extractor';

interface ArticleImporterProps {
  onImport: (title: string, content: string) => void;
  onClear: () => void;
}

type Status = 'idle' | 'loading' | 'success' | 'error';

const LinkIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
  </svg>
);

const SpinnerIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
    style={{ animation: 'cs-spin 0.8s linear infinite' }}>
    <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
    <style>{`@keyframes cs-spin { to { transform: rotate(360deg); } }`}</style>
  </svg>
);

const CheckIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M20 6L9 17l-5-5"/>
  </svg>
);

export const ArticleImporter: React.FC<ArticleImporterProps> = ({ onImport, onClear }) => {
  const [url, setUrl] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  const canImport = url.trim().length > 0 && status !== 'loading';

  const handleImport = async () => {
    const trimmed = url.trim();
    if (!trimmed) return;

    setStatus('loading');
    setErrorMsg('');
    onClear();

    try {
      const article = await fetchArticle(trimmed);
      const markdown = articleToMarkdown(article);
      onImport(article.title, markdown);
      setStatus('success');
      // Reset after short delay so user sees the ✓
      setTimeout(() => setStatus('idle'), 2000);
    } catch (err) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : '导入失败，请检查链接是否有效');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && canImport) {
      void handleImport();
    }
  };

  return (
    <div style={{
      background: 'var(--c-surface)',
      border: `1px solid ${status === 'error' ? 'var(--c-danger)' : status === 'success' ? 'var(--c-success, #22c55e)' : 'var(--c-border)'}`,
      borderRadius: 12,
      padding: '14px 18px',
      transition: 'border-color .2s',
    }}>
      {/* Header */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 7,
        marginBottom: 10,
      }}>
        <LinkIcon />
        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--c-fg)' }}>从链接导入文章</span>
        <span style={{
          fontSize: 11, color: 'var(--c-fg-subtle)',
          padding: '1px 7px',
          border: '1px solid var(--c-border)',
          borderRadius: 20,
        }}>自动提取正文</span>
      </div>

      {/* Input row */}
      <div style={{ display: 'flex', gap: 8, alignItems: 'stretch' }}>
        <input
          type="url"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            if (status === 'error') setStatus('idle');
          }}
          onKeyDown={handleKeyDown}
          placeholder="粘贴文章链接，如 https://example.com/article..."
          style={{
            flex: 1,
            padding: '9px 12px',
            background: 'var(--c-canvas)',
            border: '1px solid var(--c-border-subtle)',
            borderRadius: 8,
            color: 'var(--c-fg)',
            fontSize: 13,
            outline: 'none',
            transition: 'border-color .15s',
          }}
          onFocus={(e) => { (e.target as HTMLInputElement).style.borderColor = 'var(--c-accent)'; }}
          onBlur={(e) => { (e.target as HTMLInputElement).style.borderColor = 'var(--c-border-subtle)'; }}
        />

        <button
          onClick={() => void handleImport()}
          disabled={!canImport}
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            padding: '9px 16px',
            borderRadius: 8,
            fontSize: 13, fontWeight: 500,
            border: 'none',
            cursor: canImport ? 'pointer' : 'not-allowed',
            flexShrink: 0,
            transition: 'opacity .15s, background .15s',
            ...(status === 'success'
              ? { background: 'var(--c-success, #22c55e)', color: '#fff', opacity: 1 }
              : canImport
                ? { background: 'var(--c-accent)', color: '#fff', opacity: 1 }
                : { background: 'var(--c-elevated)', color: 'var(--c-fg-subtle)', opacity: 0.7 }
            ),
          }}
        >
          {status === 'loading' && <SpinnerIcon />}
          {status === 'success' && <CheckIcon />}
          {status === 'loading' ? '提取中...' : status === 'success' ? '导入成功' : '导入文章'}
        </button>
      </div>

      {/* Error message */}
      {status === 'error' && errorMsg && (
        <div style={{
          marginTop: 8,
          fontSize: 12,
          color: 'var(--c-danger)',
          lineHeight: 1.5,
          whiteSpace: 'pre-line',
        }}>
          {errorMsg}
        </div>
      )}

    </div>
  );
};
