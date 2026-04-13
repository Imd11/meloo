import React, { useState, useEffect } from 'react';
import { LockIcon } from './icons';
import { useI18n } from '../../i18n';

interface ThinkingBlockProps {
  content: string;
  isRedacted?: boolean;
  signature?: string;
  isStreaming?: boolean;
  startTime?: number;       // 流式开始时间戳 (ms)
  duration?: number;         // 预设时长 (s)，优先级高于 startTime
  defaultExpanded?: boolean;
  renderMarkdown?: (content: string) => { __html: string };
}

// Brain icon (对齐 DeepTutor TraceIcon)
const BrainIcon = ({ size = 12, className = '' }: { size?: number; className?: string }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
  >
    <path d="M9.5 2A2.5 2.5 0 0 1 12 4.5v15a2.5 2.5 0 0 1-4.96.44 2.5 2.5 0 0 1-2.96-3.08 3 3 0 0 1-.34-5.58 2.5 2.5 0 0 1 1.32-4.24 2.5 2.5 0 0 1 4.44-2.44Z"/>
    <path d="M14.5 2A2.5 2.5 0 0 0 12 4.5v15a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24 2.5 2.5 0 0 0-4.44-2.44Z"/>
  </svg>
);

export const ThinkingBlock: React.FC<ThinkingBlockProps> = ({
  content,
  isRedacted = false,
  signature,
  isStreaming = false,
  startTime,
  duration,
  defaultExpanded = false,
  renderMarkdown,
}) => {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // 仅在 thinking 阶段活跃时每秒更新
  useEffect(() => {
    if (!isStreaming || !startTime) return;

    const updateElapsed = () => {
      setElapsedSeconds(Math.max(1, Math.round((Date.now() - startTime) / 1000)));
    };

    updateElapsed();
    const interval = setInterval(updateElapsed, 1000);
    return () => clearInterval(interval);
  }, [isStreaming, startTime]);

  const displayDuration = duration ?? elapsedSeconds;
  const hasDuration = isStreaming ? elapsedSeconds > 0 : (duration ?? 0) > 0;

  if (!content && !isStreaming) return null;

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
            background: 'var(--c-accent-muted)',
            border: '1px solid var(--c-border)',
            color: 'var(--c-fg-muted)',
            fontSize: 13,
          }}
        >
          <LockIcon />
          <span>{t('ai.thinking.redacted')}</span>
          {signature ? <span style={{ fontFamily: 'ui-monospace, monospace', fontSize: 11, opacity: 0.7 }}>({signature.slice(0, 12)}...)</span> : null}
        </div>
      </div>
    );
  }

  // 生成 heading 文本
  const getHeadingText = () => {
    if (isStreaming) {
      if (hasDuration && displayDuration > 0) {
        return t('ai.thinking.activeWithDuration', { duration: displayDuration });
      }
      return t('ai.thinking.active');
    }
    if (hasDuration && displayDuration > 0) {
      return t('ai.thinking.idleWithDuration', { duration: displayDuration });
    }
    return t('ai.thinking.idle');
  };

  const headingText = getHeadingText();

  return (
    <div style={{ marginBottom: '12px', position: 'relative' }}>
      {/* Header Row - 对齐 DeepTutor */}
      <div
        onClick={() => setExpanded((value) => !value)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          cursor: 'pointer',
          userSelect: 'none',
          fontSize: 12,
          fontWeight: 500,
          color: 'var(--c-fg-muted)',
        }}
      >
        {/* Chevron 图标 - 无背景 */}
        <svg
          width={12}
          height={12}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          style={{
            transform: expanded ? 'rotate(90deg)' : 'rotate(0deg)',
            transition: 'transform 0.2s ease',
            flexShrink: 0,
          }}
        >
          <path d="M9 18l6-6-6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>

        {/* Brain Icon */}
        <BrainIcon size={12} className="shrink-0" />

        {/* Heading Text */}
        <span>{headingText}</span>

        {/* Loading spinner when streaming */}
        {isStreaming && (
          <div
            style={{
              width: 10,
              height: 10,
              borderRadius: '50%',
              border: '1.5px solid var(--c-fg-muted)',
              borderTopColor: 'transparent',
              animation: 'spin 0.8s linear infinite',
            }}
          />
        )}
      </div>

      {/* Expanded Content - 对齐 DeepTutor TraceSection 风格 */}
      {expanded && (
        <div style={{ marginTop: 8 }}>
          {/* "Thought" Label */}
          <div
            style={{
              fontSize: 10,
              fontWeight: 600,
              letterSpacing: '0.04em',
              color: 'var(--c-fg-muted)',
              opacity: 0.7,
              marginBottom: 4,
              textTransform: 'none',
              fontStyle: 'normal',
            }}
          >
            {t('ai.thinking.sectionLabel')}
          </div>

          {/* Content */}
          <div
            style={{
              fontSize: 11.5,
              lineHeight: 1.6,
              color: 'var(--c-fg-muted)',
              fontStyle: 'italic',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            {renderMarkdown ? (
              <div
                className="markdown-content"
                dangerouslySetInnerHTML={renderMarkdown(content)}
              />
            ) : (
              content
            )}
          </div>
        </div>
      )}
    </div>
  );
};
