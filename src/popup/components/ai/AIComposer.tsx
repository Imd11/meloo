import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n';

interface AIComposerProps {
  isStreaming: boolean;
  onSendMessage: (content: string) => Promise<void>;
  onStopGeneration: () => void;
  selectedModelMode: 'chat' | 'reasoner';
  onSelectModelMode: (mode: 'chat' | 'reasoner') => void;
  appContext: any;
  messagesContainerRef?: React.MutableRefObject<HTMLDivElement | null>;
  autoFocusToken?: string | number;
}

export const AIComposer: React.FC<AIComposerProps> = ({
  isStreaming,
  onSendMessage,
  onStopGeneration,
  selectedModelMode,
  onSelectModelMode,
  appContext: _appContext,
  messagesContainerRef,
  autoFocusToken,
}) => {
  const { t } = useI18n();
  const [inputValue, setInputValue] = useState('');
  const [isAddHovered, setIsAddHovered] = useState(false);
  const [isModelHovered, setIsModelHovered] = useState(false);
  const [isModelMenuOpen, setIsModelMenuOpen] = useState(false);
  const [isSendHovered, setIsSendHovered] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const modelOptions = [
    { id: 'chat', label: t('ai.model.chat') },
    { id: 'reasoner', label: t('ai.model.reasoner') },
  ] as const;

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = '30px';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 150)}px`;
  }, [inputValue]);

  useEffect(() => {
    if (!autoFocusToken) return;
    textareaRef.current?.focus();
  }, [autoFocusToken]);

  useEffect(() => {
    if (!isModelMenuOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!modelMenuRef.current?.contains(event.target as Node)) {
        setIsModelMenuOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsModelMenuOpen(false);
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [isModelMenuOpen]);

  const handleSend = useCallback(async () => {
    const content = inputValue.trim();
    if (!content || isStreaming) return;
    setInputValue('');
    if (textareaRef.current) {
      textareaRef.current.style.height = '30px';
    }
    await onSendMessage(content);
  }, [inputValue, isStreaming, onSendMessage]);

  const forwardWheelToMessages = useCallback(
    (event: React.WheelEvent<HTMLDivElement>) => {
      const container = messagesContainerRef?.current;
      if (!container) return;

      const target = event.target as HTMLElement | null;
      const textarea = target?.closest('textarea');
      if (textarea) {
        const canScrollSelf = textarea.scrollHeight > textarea.clientHeight + 1;
        const isScrollingDown = event.deltaY > 0;
        const isAtTop = textarea.scrollTop <= 0;
        const isAtBottom = textarea.scrollTop + textarea.clientHeight >= textarea.scrollHeight - 1;

        if (canScrollSelf && !((isScrollingDown && isAtBottom) || (!isScrollingDown && isAtTop))) {
          return;
        }
      }

      event.preventDefault();
      container.scrollTop += event.deltaY;
    },
    [messagesContainerRef],
  );

  return (
    <div
      data-ai-scroll-container="composer"
      onWheel={forwardWheelToMessages}
      style={{ padding: '0 16px 12px', flexShrink: 0, overscrollBehavior: 'contain' }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void handleSend();
        }}
        style={{
          display: 'flex',
          flexDirection: 'column',
          borderRadius: 24,
          border: '1px solid var(--c-border)',
          background: 'var(--c-canvas)',
          padding: 12,
          gap: 8,
          transition: 'border-color 0.2s',
        }}
        onFocus={(event) => {
          event.currentTarget.style.borderColor = 'var(--c-fg-muted)';
        }}
        onBlur={(event) => {
          event.currentTarget.style.borderColor = 'var(--c-border)';
        }}
      >
        <textarea
          ref={textareaRef}
          value={inputValue}
          onChange={(event) => setInputValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              if (inputValue.trim() && !isStreaming) {
                void handleSend();
              }
            }
          }}
          placeholder={isStreaming ? t('ai.composer.placeholderStreaming') : t('ai.composer.placeholderIdle')}
          style={{
            width: '100%',
            minHeight: 30,
            maxHeight: 150,
            resize: 'none',
            border: 'none',
            background: 'transparent',
            color: 'var(--c-fg)',
            fontSize: 13,
            outline: 'none',
            fontFamily: 'inherit',
            padding: 4,
            lineHeight: '1.5',
          }}
        />

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button
              type="button"
              title={t('ai.composer.addAttachment')}
              onMouseEnter={() => setIsAddHovered(true)}
              onMouseLeave={() => setIsAddHovered(false)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 28,
                height: 28,
                borderRadius: '50%',
                background: isAddHovered ? 'var(--c-elevated)' : 'transparent',
                border: 'none',
                color: 'var(--c-fg)',
                cursor: 'pointer',
                transition: 'all 0.2s',
              }}
            >
              <PlusIcon />
            </button>

            <div
              ref={modelMenuRef}
              style={{ position: 'relative' }}
              onMouseEnter={() => setIsModelHovered(true)}
              onMouseLeave={() => setIsModelHovered(false)}
            >
              <button
                type="button"
                onClick={() => setIsModelMenuOpen((value) => !value)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  fontSize: 12,
                  color: isModelHovered || isModelMenuOpen ? 'var(--c-fg)' : 'var(--c-fg-muted)',
                  background: isModelHovered || isModelMenuOpen ? 'var(--c-elevated)' : 'transparent',
                  padding: '4px 10px',
                  borderRadius: 14,
                  cursor: 'pointer',
                  transition: 'all 0.2s',
                  border: 'none',
                }}
              >
                <span>{modelOptions.find((option) => option.id === selectedModelMode)?.label ?? t('ai.model.chat')}</span>
                <ChevronDownIcon />
              </button>

              {isModelMenuOpen ? (
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    bottom: 'calc(100% + 8px)',
                    minWidth: 112,
                    padding: 6,
                    borderRadius: 12,
                    border: '1px solid var(--c-border)',
                    background: 'var(--c-surface)',
                    boxShadow: '0 10px 28px rgba(0,0,0,0.12)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                    zIndex: 20,
                  }}
                >
                  {modelOptions.map((option) => {
                    const isSelected = option.id === selectedModelMode;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => {
                          onSelectModelMode(option.id);
                          setIsModelMenuOpen(false);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 12,
                          width: '100%',
                          padding: '8px 10px',
                          borderRadius: 8,
                          border: 'none',
                          background: isSelected ? 'var(--c-elevated)' : 'transparent',
                          color: isSelected ? 'var(--c-fg)' : 'var(--c-fg-muted)',
                          fontSize: 12,
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                      >
                        <span>{option.label}</span>
                        {isSelected ? <CheckIcon /> : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </div>

          {isStreaming ? (
            <button
              type="button"
              onClick={onStopGeneration}
              title={t('ai.composer.stopGeneration')}
              style={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                background: 'var(--c-border-subtle)',
                color: 'var(--c-fg)',
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.2s',
              }}
            >
              <StopIcon />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!inputValue.trim()}
              onMouseEnter={() => setIsSendHovered(true)}
              onMouseLeave={() => setIsSendHovered(false)}
              style={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                background: inputValue.trim() ? (isSendHovered ? 'var(--c-fg)' : 'var(--c-border-subtle)') : 'var(--c-border-subtle)',
                color: inputValue.trim() ? (isSendHovered ? 'var(--c-canvas)' : 'var(--c-fg-muted)') : 'var(--c-fg-subtle)',
                border: 'none',
                cursor: inputValue.trim() ? 'pointer' : 'default',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.2s',
              }}
            >
              <SendIcon />
            </button>
          )}
        </div>
      </form>
    </div>
  );
};

const PlusIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="12" y1="5" x2="12" y2="19" />
    <line x1="5" y1="12" x2="19" y2="12" />
  </svg>
);

const ChevronDownIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="6 9 12 15 18 9" />
  </svg>
);

const CheckIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

const SendIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
    <path d="M12 19V5M5 12l7-7 7 7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const StopIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
    <rect x="7" y="7" width="10" height="10" rx="2" />
  </svg>
);
