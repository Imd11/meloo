import React, { useMemo } from 'react';
import { marked } from 'marked';
import type { Tokens } from 'marked';
import DOMPurify from 'dompurify';
import Prism from 'prismjs';

// ── Prism language imports (most common) ────────────────────────────────────
import 'prismjs/components/prism-javascript';
import 'prismjs/components/prism-typescript';
import 'prismjs/components/prism-jsx';
import 'prismjs/components/prism-tsx';
import 'prismjs/components/prism-css';
import 'prismjs/components/prism-python';
import 'prismjs/components/prism-bash';
import 'prismjs/components/prism-json';
import 'prismjs/components/prism-sql';
import 'prismjs/components/prism-java';
import 'prismjs/components/prism-go';
import 'prismjs/components/prism-rust';
import 'prismjs/components/prism-yaml';
import 'prismjs/components/prism-markdown';

import '../styles/markdown.css';

// ── Configure marked (module-level, runs once) ──────────────────────────────

const escapeHtml = (str: string) =>
  str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const FILE_URL_ALLOWED_REGEXP = /^(?:(?:https?|mailto|tel|file|data):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i;
const ABSOLUTE_LOCAL_PATH_REGEXP =
  /^(?:\/Users\/|\/Volumes\/|\/private\/|\/home\/|\/mnt\/|[A-Za-z]:[\\/])/;

const toFileUrl = (value: string): string => {
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith('file://')) return trimmed;

  const normalizedPath = /^[A-Za-z]:[\\/]/.test(trimmed)
    ? `/${trimmed.replace(/\\/g, '/')}`
    : trimmed;

  return `file://${encodeURI(normalizedPath).replace(/#/g, '%23').replace(/\?/g, '%3F')}`;
};

const normalizeRenderableAssetUrl = (value: string): string => {
  const trimmed = value.trim();
  if (!trimmed) return trimmed;
  return ABSOLUTE_LOCAL_PATH_REGEXP.test(trimmed) ? toFileUrl(trimmed) : trimmed;
};

const normalizeLocalAssetUrlsInHtml = (html: string): string => {
  if (typeof DOMParser === 'undefined') return html;

  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  doc.querySelectorAll('img[src]').forEach((image) => {
    const source = image.getAttribute('src');
    if (!source) return;
    image.setAttribute('src', normalizeRenderableAssetUrl(source));
  });

  return doc.body.innerHTML;
};

marked.use({
  gfm: true,
  breaks: false,
  renderer: {
    link({ href, title, tokens }) {
      const text = this.parser.parseInline(tokens);
      const safeHref = href ?? '';
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
      return `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer"${titleAttr}>${text}</a>`;
    },
    code({ text, lang }: Tokens.Code): string {
      const language = (lang || '').toLowerCase().split(/[ \t]/)[0];
      if (language && Prism.languages[language]) {
        try {
          const highlighted = Prism.highlight(
            text,
            Prism.languages[language],
            language,
          );
          return `<pre><code class="language-${language}">${highlighted}</code></pre>`;
        } catch { /* fall through */ }
      }
      return `<pre><code>${escapeHtml(text)}</code></pre>`;
    },
  },
});

const SANITIZE_OPTS = {
  USE_PROFILES: { html: true, svg: true, svgFilters: true, mathMl: true },
  ADD_ATTR: ['style'],
  ALLOWED_URI_REGEXP: FILE_URL_ALLOWED_REGEXP,
};

function normalizeMarkdown(md: string): string {
  // Normalize line endings; recover accidentally escaped image brackets from
  // clipboard sources (e.g. !\[alt\](url) → ![alt](url))
  return (md || '')
    .replace(/\r\n/g, '\n')
    .replace(/!\\\[([^\]]*)\\\]\(([^)\n]+)\)/g, '![$1]($2)')
    .replace(/!\[([^\]]*)\][ \t]*\n[ \t]*\(([^)\n]+)\)/g, '![$1]($2)');
}

function makeTaskCheckboxesInteractive(html: string): string {
  return html.replace(/<input([^>]*type="checkbox"[^>]*)>/g, (_match, attrs: string) => {
    const normalizedAttrs = attrs
      .replace(/\sdisabled(?:="[^"]*")?/gi, '')
      .replace(/\scontenteditable="[^"]*"/gi, '')
      .replace(/\sdata-task-checkbox="[^"]*"/gi, '');
    return `<input${normalizedAttrs} data-task-checkbox="true" contenteditable="false">`;
  });
}

function markdownToHtml(md: string): string {
  try {
    const html = marked.parse(normalizeMarkdown(md)) as string;
    const normalizedHtml = normalizeLocalAssetUrlsInHtml(html);
    return makeTaskCheckboxesInteractive(DOMPurify.sanitize(normalizedHtml, SANITIZE_OPTS));
  } catch {
    return '';
  }
}

// ── Component ────────────────────────────────────────────────────────────────

interface MarkdownPreviewProps {
  title?: string;
  content: string;
  embedded?: boolean;
}

export const renderMarkdownPreviewHtml = (content: string): string => markdownToHtml(content);

export const MarkdownPreview: React.FC<MarkdownPreviewProps> = ({ title, content, embedded = false }) => {
  const html = useMemo(() => markdownToHtml(content), [content]);

  return (
    <div style={{
      background: embedded ? 'transparent' : 'var(--c-surface)',
      border: embedded ? 'none' : '1px solid var(--c-border)',
      borderRadius: embedded ? 0 : 12,
      overflow: 'hidden',
    }}>
      {title && !embedded && (
        <div style={{
          padding: '14px 18px',
          borderBottom: '1px solid var(--c-border-subtle)',
          fontSize: 15,
          fontWeight: 600,
          color: 'var(--c-fg)',
          lineHeight: 1.4,
        }}>
          {title}
        </div>
      )}
      <div
        className="cs-md"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
};
