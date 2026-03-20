import React, { useEffect, useRef, useState } from 'react';

interface ThinkingBlockProps {
  content: string;
  isStreaming?: boolean;
  defaultExpanded?: boolean;
}

export const ThinkingBlock: React.FC<ThinkingBlockProps> = ({
  content,
  isStreaming = false,
  defaultExpanded = false,
}) => {
  const [expanded, setExpanded] = useState(defaultExpanded || isStreaming);
  const [elapsed, setElapsed] = useState(0);
  const startRef = useRef<number | null>(null);

  useEffect(() => {
    if (isStreaming) {
      if (!startRef.current) {
        startRef.current = Date.now();
      }
      setExpanded(true);
      const tick = () => {
        if (!startRef.current) return;
        setElapsed(Math.max(1, Math.floor((Date.now() - startRef.current) / 1000)));
      };
      tick();
      const id = window.setInterval(tick, 1000);
      return () => clearInterval(id);
    }

    if (!isStreaming && startRef.current) {
      setElapsed(Math.max(1, Math.floor((Date.now() - startRef.current) / 1000)));
    }
  }, [isStreaming]);

  useEffect(() => {
    if (!isStreaming && !defaultExpanded) {
      setExpanded(false);
    }
  }, [defaultExpanded, isStreaming]);

  if (!content) return null;

  return (
    <div style={{ padding: '2px 0' }}>
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          padding: '6px 12px',
          borderRadius: 999,
          border: '1px solid var(--c-border)',
          background: 'color-mix(in srgb, var(--c-elevated) 86%, transparent)',
          cursor: 'pointer',
        }}
      >
        <span style={{ width: 14, height: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--c-fg-muted)', flexShrink: 0 }}>
          {isStreaming ? (
            <svg width="14" height="14" viewBox="0 0 24 24" style={{ animation: 'cs-agent-spin 1s linear infinite' }}>
              <path d="M12 3a9 9 0 1 0 9 9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              <path d="M12 1.5v3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24">
              <path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.8c.6.4 1 1.1 1 1.8V18h6v-1.4c0-.7.4-1.4 1-1.8A7 7 0 0 0 12 2Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </span>
        <span style={{ fontSize: 13, color: 'var(--c-fg-muted)' }}>正在思考</span>
        {elapsed > 0 && <span style={{ fontSize: 12, color: 'var(--c-fg-subtle)', fontVariantNumeric: 'tabular-nums' }}>{elapsed}s</span>}
        <svg width="14" height="14" viewBox="0 0 24 24" style={{ transform: expanded ? 'rotate(90deg)' : 'rotate(0deg)', transition: 'transform .18s ease', color: 'var(--c-fg-subtle)' }}>
          <path d="M9 18l6-6-6-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {expanded && (
        <div style={{ marginLeft: 8, padding: '6px 8px 8px 10px' }}>
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 12,
              background: 'var(--c-canvas)',
              border: '1px solid var(--c-border-subtle)',
              fontSize: 13,
              lineHeight: 1.7,
              color: 'var(--c-fg-muted)',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            {content}
          </div>
        </div>
      )}
    </div>
  );
};
