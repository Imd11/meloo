import React, { useState } from 'react';
import { fetchArticle, articleToMarkdown } from '@/utils/extractor';
import { useI18n } from '../i18n';

interface ArticleImporterProps {
  onImport: (title: string, content: string) => Promise<void> | void;
  variant?: 'panel' | 'embedded';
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

export const ArticleImporter: React.FC<ArticleImporterProps> = ({ onImport, variant = 'panel' }) => {
  const { t } = useI18n();
  const [url, setUrl] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  const canImport = url.trim().length > 0 && status !== 'loading';

  const handleImport = async () => {
    const trimmed = url.trim();
    if (!trimmed) return;

    setStatus('loading');
    setErrorMsg('');

    try {
      const article = await fetchArticle(trimmed);
      const markdown = articleToMarkdown(article);
      await onImport(article.title, markdown);
      setStatus('success');
      // Reset after short delay so user sees the ✓
      setTimeout(() => {
        setStatus('idle');
      }, 2000);
    } catch (err) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : t('import.errorDefault'));
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && canImport) {
      void handleImport();
    }
  };

  const applyImportHover = (button: HTMLButtonElement) => {
    if (!canImport) return;
    button.style.opacity = '0.92';
    button.style.transform = 'translateY(-1px)';
  };

  const resetImportHover = (button: HTMLButtonElement) => {
    button.style.opacity = status === 'success' || canImport ? '1' : '0.7';
    button.style.transform = 'translateY(0)';
  };

  return (
    <div style={{
      background: variant === 'panel' ? 'var(--c-panel)' : 'transparent',
      border: variant === 'panel' ? `1px solid ${status === 'error' ? 'var(--c-danger)' : 'var(--c-border)'}` : 'none',
      borderRadius: variant === 'panel' ? 12 : 0,
      padding: variant === 'panel' ? '10px 14px' : 0,
      transition: 'border-color .2s, box-shadow .2s',
      boxShadow: variant === 'panel' && status === 'success'
        ? '0 0 0 1px color-mix(in srgb, var(--c-fg) 8%, transparent)'
        : 'none',
    }}>
      <div style={{
        display: 'grid',
        gridTemplateColumns: variant === 'embedded' ? '1fr' : 'auto minmax(0, 1fr) auto',
        alignItems: variant === 'embedded' ? 'stretch' : 'center',
        gap: variant === 'embedded' ? 12 : 10,
      }}>
        <div style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          minWidth: 0,
        }}>
          <div style={{ color: 'var(--c-fg-muted)', flexShrink: 0 }}>
            <LinkIcon />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--c-fg)', lineHeight: 1.05 }}>
              {t('import.link')}
            </div>
          </div>
        </div>
        <input
          type="url"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            if (status === 'error') setStatus('idle');
          }}
          onKeyDown={handleKeyDown}
          placeholder={t('import.placeholder')}
          style={{
            minWidth: 0,
            width: '100%',
            height: 40,
            padding: '0 14px',
            background: 'var(--c-canvas)',
            border: '1px solid var(--c-border)',
            borderRadius: 10,
            color: 'var(--c-fg)',
            fontSize: 13.5,
            outline: 'none',
            transition: 'border-color .15s, box-shadow .15s, background .15s',
          }}
          onFocus={(e) => {
            (e.target as HTMLInputElement).style.borderColor = 'var(--c-accent)';
            (e.target as HTMLInputElement).style.boxShadow = '0 0 0 3px color-mix(in srgb, var(--c-elevated) 76%, transparent)';
            (e.target as HTMLInputElement).style.background = 'var(--c-surface)';
          }}
          onBlur={(e) => {
            (e.target as HTMLInputElement).style.borderColor = 'var(--c-border)';
            (e.target as HTMLInputElement).style.boxShadow = 'none';
            (e.target as HTMLInputElement).style.background = 'var(--c-canvas)';
          }}
        />
        <button
          onClick={() => void handleImport()}
          disabled={!canImport}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 6,
            justifyContent: 'center',
            height: 40,
            padding: '0 16px',
            width: variant === 'embedded' ? 'fit-content' : undefined,
            justifySelf: variant === 'embedded' ? 'end' : undefined,
            borderRadius: 10,
            fontSize: 12.5, fontWeight: 600,
            border: 'none',
            cursor: canImport ? 'pointer' : 'not-allowed',
            flexShrink: 0,
            whiteSpace: 'nowrap',
            transition: 'opacity .15s, background .15s, transform .15s',
            ...(status === 'success'
              ? { background: 'var(--c-accent)', color: '#fff', opacity: 1 }
              : canImport
                ? { background: 'var(--c-accent)', color: '#fff', opacity: 1 }
                : { background: 'var(--c-elevated)', color: 'var(--c-fg-subtle)', opacity: 0.7 }
            ),
          }}
          onMouseEnter={(event) => applyImportHover(event.currentTarget)}
          onMouseLeave={(event) => resetImportHover(event.currentTarget)}
        >
          {status === 'loading' && <SpinnerIcon />}
          {status === 'success' && <CheckIcon />}
          {status === 'loading' ? t('import.loading') : status === 'success' ? t('import.success') : t('import.link')}
        </button>
      </div>

      {status === 'error' && errorMsg && (
        <div style={{
          marginTop: 8,
          paddingLeft: 38,
          fontSize: 11.5,
          color: 'var(--c-danger)',
          lineHeight: 1.4,
          whiteSpace: 'pre-line',
        }}>
          {errorMsg}
        </div>
      )}

    </div>
  );
};
