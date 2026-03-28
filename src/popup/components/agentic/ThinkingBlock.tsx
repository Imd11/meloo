import React, { useState } from 'react';
import { LockIcon } from './icons';

interface ThinkingBlockProps {
  content: string;
  isRedacted?: boolean;
  signature?: string;
  isStreaming?: boolean;
  startTime?: number;
  duration?: number;
  defaultExpanded?: boolean;
  renderMarkdown?: (content: string) => { __html: string };
}

export const ThinkingBlock: React.FC<ThinkingBlockProps> = ({
  content,
  isRedacted = false,
  signature,
  isStreaming = false,
  defaultExpanded = false,
  renderMarkdown,
}) => {
  const [expanded, setExpanded] = useState(defaultExpanded);

  if (!content) return null;

  if (isRedacted) {
    return (
      <div style={{ fontFamily: 'inherit', padding: '2px 0' }}>
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '4px 12px',
            borderRadius: 999,
            background: 'rgba(228,228,231,0.7)',
            border: '1px solid rgba(228,228,231,0.8)',
            color: '#71717A',
            fontSize: 13,
          }}
        >
          <LockIcon />
          <span>思考过程已隐藏</span>
          {signature ? <span style={{ fontFamily: 'ui-monospace, monospace', fontSize: 11, opacity: 0.7 }}>({signature.slice(0, 12)}...)</span> : null}
        </div>
      </div>
    );
  }

  const heading = isStreaming ? '正在思考...' : '思考已完成';

  return (
    <div style={{ marginBottom: '12px', position: 'relative' }}>
      <div
        onClick={() => setExpanded((value) => !value)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          cursor: 'pointer',
          userSelect: 'none',
          fontSize: '13px',
          color: isStreaming ? '#18181B' : 'var(--c-fg-muted)',
          fontWeight: 500,
          opacity: isStreaming ? 1 : 0.8,
        }}
      >
        <div
          style={{
            width: '18px',
            height: '18px',
            borderRadius: '4px',
            background: isStreaming ? '#f4f4f5' : 'var(--c-elevated)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            style={{
              transform: expanded ? 'rotate(90deg)' : 'rotate(0deg)',
              transition: 'transform 0.2s ease',
            }}
          >
            <path d="M9 18l6-6-6-6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <span
          style={{
            position: 'relative',
            display: 'inline-block',
            color: 'var(--c-fg-muted)',
            overflow: 'hidden',
          }}
        >
          {heading}
          {isStreaming && (
            <span
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                height: '100%',
                background: 'linear-gradient(110deg, transparent 40%, #18181B 48%, #18181B 52%, transparent 60%)',
                backgroundSize: '200% 100%',
                backgroundRepeat: 'no-repeat',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                animation: 'lightSweep 1.7s infinite linear',
              }}
            >
              {heading}
            </span>
          )}
        </span>
      </div>

      {expanded ? (
        <div
          style={{
            marginTop: '8px',
            paddingLeft: '24px',
            borderLeft: '1px dashed var(--c-border)',
          }}
        >
          <div style={{ paddingTop: '2px', fontSize: 12.5, lineHeight: 1.7, color: 'var(--c-fg-muted)' }}>
            {renderMarkdown ? (
              <div
                className="markdown-content"
                style={{ fontSize: 12.5, lineHeight: 1.7, color: 'var(--c-fg-muted)', padding: '0', fontStyle: 'italic' }}
                dangerouslySetInnerHTML={renderMarkdown(content)}
              />
            ) : (
              <div
                style={{
                  fontSize: 12.5,
                  lineHeight: 1.7,
                  color: 'var(--c-fg-muted)',
                  padding: '0',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  fontStyle: 'italic',
                }}
              >
                {content}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
};
