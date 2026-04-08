/**
 * AIComposer - 输入框
 *
 * DeepTutor 风格：
 * - 上下文信息栏（当前文件、平台等）
 * - 自适应高度 textarea
 * - 明确的发送/停止按钮
 * - 快捷键提示
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';

interface AIComposerProps {
  isStreaming: boolean;
  onSendMessage: (content: string) => Promise<void>;
  onStopGeneration: () => void;
  appContext: any;
}

export const AIComposer: React.FC<AIComposerProps> = ({
  isStreaming,
  onSendMessage,
  onStopGeneration,
  appContext,
}) => {
  const [inputValue, setInputValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Auto-resize textarea
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = '24px';
    const next = Math.max(textarea.scrollHeight, 24);
    const bounded = Math.min(next, 120);
    textarea.style.height = `${bounded}px`;
    textarea.style.overflowY = next > 120 ? 'auto' : 'hidden';
  }, [inputValue]);

  // Focus on mount
  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  // Auto-focus when not streaming and empty
  useEffect(() => {
    if (!isStreaming && inputValue === '' && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [isStreaming, inputValue]);

  const handleSend = useCallback(async () => {
    const content = inputValue.trim();
    if (!content || isStreaming) return;
    setInputValue('');
    // Reset height
    if (textareaRef.current) {
      textareaRef.current.style.height = '24px';
    }
    await onSendMessage(content);
  }, [inputValue, isStreaming, onSendMessage]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  // Get current context info
  const getContextInfo = useCallback(() => {
    if (!appContext?.getCurrentState) return [];

    const snapshot = appContext.getCurrentState();
    const parts: { label: string; value: string }[] = [];

    if (snapshot.title) {
      parts.push({ label: '标题', value: snapshot.title.slice(0, 25) });
    }
    if (snapshot.activeFile?.name) {
      parts.push({ label: '文件', value: snapshot.activeFile.name });
    }
    if (snapshot.contentType) {
      const typeMap: Record<string, string> = {
        post: '动态',
        article: '文章',
        podcast: '播客',
      };
      parts.push({ label: '类型', value: typeMap[snapshot.contentType] || snapshot.contentType });
    }
    if (snapshot.selectedPlatforms?.length > 0) {
      parts.push({ label: '平台', value: `${snapshot.selectedPlatforms.length}个已选` });
    }

    return parts;
  }, [appContext]);

  const contextInfo = getContextInfo();

  return (
    <div
      style={{
        padding: '12px 14px 14px',
        borderTop: '1px solid var(--c-border)',
        background: 'var(--c-surface)',
      }}
    >
      {/* Context Info Bar - Shows current app state */}
      {contextInfo.length > 0 && (
        <div
          style={{
            marginBottom: 10,
            padding: '6px 10px',
            borderRadius: 8,
            background: 'var(--c-elevated)',
            border: '1px solid var(--c-border)',
            display: 'flex',
            flexWrap: 'wrap',
            gap: '6px 16px',
          }}
        >
          {contextInfo.map((info, idx) => (
            <div
              key={idx}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 11,
              }}
            >
              <span
                style={{
                  color: 'var(--c-fg-muted)',
                  fontWeight: 500,
                }}
              >
                {info.label}:
              </span>
              <span
                style={{
                  color: 'var(--c-fg)',
                }}
              >
                {info.value}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Input Area */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-end',
          gap: 10,
        }}
      >
        {/* Textarea Container */}
        <div
          style={{
            flex: 1,
            borderRadius: 14,
            border: '1.5px solid var(--c-border)',
            background: 'var(--c-canvas)',
            transition: 'border-color 0.15s',
          }}
          onFocus={() => {
            // Add focus ring logic if needed
          }}
        >
          <textarea
            ref={textareaRef}
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="输入你的问题或指令..."
            disabled={isStreaming}
            style={{
              flex: 1,
              width: '100%',
              border: 'none',
              background: 'transparent',
              outline: 'none',
              resize: 'none',
              fontSize: 14,
              lineHeight: 1.5,
              color: 'var(--c-fg)',
              minHeight: 24,
              maxHeight: 120,
              padding: '10px 14px',
              borderRadius: 14,
            }}
            rows={1}
          />
        </div>

        {/* Send / Stop Button */}
        {isStreaming ? (
          <button
            onClick={onStopGeneration}
            title="停止生成"
            style={{
              width: 42,
              height: 42,
              borderRadius: 12,
              border: 'none',
              background: 'var(--c-danger)',
              color: '#fff',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'opacity 0.15s, transform 0.1s',
              flexShrink: 0,
            }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLButtonElement).style.opacity = '0.85';
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLButtonElement).style.opacity = '1';
            }}
          >
            <StopIcon />
          </button>
        ) : (
          <button
            onClick={() => void handleSend()}
            disabled={!inputValue.trim()}
            title="发送 (Enter)"
            style={{
              width: 42,
              height: 42,
              borderRadius: 12,
              border: 'none',
              background: inputValue.trim() ? 'var(--c-fg)' : 'var(--c-elevated)',
              color: inputValue.trim() ? 'var(--c-surface)' : 'var(--c-fg-muted)',
              cursor: inputValue.trim() ? 'pointer' : 'not-allowed',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'background 0.15s, transform 0.1s',
              flexShrink: 0,
            }}
            onMouseEnter={(e) => {
              if (inputValue.trim()) {
                (e.currentTarget as HTMLButtonElement).style.transform = 'scale(1.05)';
              }
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLButtonElement).style.transform = 'scale(1)';
            }}
          >
            <SendIcon />
          </button>
        )}
      </div>

      {/* Hint */}
      <div
        style={{
          marginTop: 8,
          fontSize: 10.5,
          color: 'var(--c-fg-subtle)',
          textAlign: 'center',
        }}
      >
        <kbd
          style={{
            padding: '1px 5px',
            borderRadius: 4,
            background: 'var(--c-elevated)',
            border: '1px solid var(--c-border)',
            fontSize: 10,
            fontFamily: 'inherit',
          }}
        >
          Enter
        </kbd>{' '}
        发送{' '}
        <kbd
          style={{
            padding: '1px 5px',
            borderRadius: 4,
            background: 'var(--c-elevated)',
            border: '1px solid var(--c-border)',
            fontSize: 10,
            fontFamily: 'inherit',
          }}
        >
          Shift + Enter
        </kbd>{' '}
        换行
      </div>
    </div>
  );
};

// Icons
const SendIcon = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <line x1="22" y1="2" x2="11" y2="13" />
    <polygon points="22 2 15 22 11 13 2 9 22 2" />
  </svg>
);

const StopIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
    <rect x="6" y="6" width="12" height="12" rx="2" />
  </svg>
);
