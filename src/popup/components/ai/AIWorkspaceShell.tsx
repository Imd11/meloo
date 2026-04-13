/**
 * AIWorkspaceShell - 工作区布局壳子
 *
 * 负责：
 * - 左右布局
 * - 顶部/中部/底部结构
 * - 会话区与对话区组合
 */

import React from 'react';
import type { AIWorkspaceState, AIWorkspaceActions } from './AIWorkspaceController';
import { AISessionSidebar } from './AISessionSidebar';
import { AIConversationView } from './AIConversationView';
import { AIComposer } from './AIComposer';
import { useI18n } from '../../i18n';

interface AIWorkspaceShellProps {
  state: AIWorkspaceState;
  actions: AIWorkspaceActions;
  renderMarkdown: (content: string) => { __html: string };
  appContext: any;
}

export const AIWorkspaceShell: React.FC<AIWorkspaceShellProps> = ({
  state,
  actions,
  renderMarkdown,
  appContext,
}) => {
  const { t } = useI18n();
  const CHAT_CLOSE_DURATION_MS = 220;
  const {
    messages,
    isStreaming,
    currentSessionId,
    currentSessionTitle,
    historySessions,
    isChatOpen,
    isHistoryOpen,
    selectedModelMode,
    copiedId,
    appliedId,
  } = state;

  const {
    sendMessage,
    stopGeneration,
    retryMessage,
    copyMessage,
    applyMessage,
    createNewSession,
    switchSession,
    deleteSession,
    openChat,
    closeChat,
    toggleHistory,
    setSelectedModelMode,
    resolveApproval,
  } = actions;

  const [launcherPosition, setLauncherPosition] = React.useState({ right: 24, bottom: 24 });
  const [windowSize, setWindowSize] = React.useState({
    width: window.innerWidth,
    height: window.innerHeight,
  });
  const [isDraggingLauncher, setIsDraggingLauncher] = React.useState(false);
  const [isChatClosing, setIsChatClosing] = React.useState(false);
  const [focusToken, setFocusToken] = React.useState(0);
  const isDraggingRef = React.useRef(false);
  const closeTimeoutRef = React.useRef<number | null>(null);
  const clickStartPosRef = React.useRef({ x: 0, y: 0 });
  const lastPointerPosRef = React.useRef({ x: 0, y: 0 });
  const messagesContainerRef = React.useRef<HTMLDivElement | null>(null);
  const panelRef = React.useRef<HTMLDivElement | null>(null);

  const applyTopIconHover = React.useCallback((button: HTMLButtonElement) => {
    button.style.background = 'var(--c-elevated)';
    button.style.color = 'var(--c-fg)';
  }, []);

  const resetTopIconHover = React.useCallback((button: HTMLButtonElement, active = false) => {
    button.style.background = active ? 'var(--c-elevated)' : 'none';
    button.style.color = active ? 'var(--c-fg)' : 'var(--c-fg-muted)';
  }, []);

  const handleOpenChat = React.useCallback(() => {
    if (closeTimeoutRef.current !== null) {
      window.clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
    setIsChatClosing(false);
    openChat();
    setFocusToken((value) => value + 1);
  }, [openChat]);

  const handleCloseChat = React.useCallback(() => {
    if (closeTimeoutRef.current !== null) {
      window.clearTimeout(closeTimeoutRef.current);
    }
    setIsChatClosing(true);
    closeTimeoutRef.current = window.setTimeout(() => {
      closeChat();
      setIsChatClosing(false);
      closeTimeoutRef.current = null;
    }, CHAT_CLOSE_DURATION_MS);
  }, [CHAT_CLOSE_DURATION_MS, closeChat]);

  React.useEffect(() => {
    return () => {
      if (closeTimeoutRef.current !== null) {
        window.clearTimeout(closeTimeoutRef.current);
      }
    };
  }, []);

  React.useEffect(() => {
    const handleResize = () => {
      setWindowSize({
        width: window.innerWidth,
        height: window.innerHeight,
      });
      setLauncherPosition((prev) => ({
        right: clamp(prev.right, 24, Math.max(24, window.innerWidth - 72)),
        bottom: clamp(prev.bottom, 24, Math.max(24, window.innerHeight - 72)),
      }));
    };

    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  React.useEffect(() => {
    const handleMouseMove = (event: MouseEvent) => {
      if (!isDraggingRef.current) return;

      const dx = event.clientX - lastPointerPosRef.current.x;
      const dy = event.clientY - lastPointerPosRef.current.y;
      lastPointerPosRef.current = { x: event.clientX, y: event.clientY };

      setLauncherPosition((prev) => ({
        right: clamp(prev.right - dx, 24, Math.max(24, window.innerWidth - 72)),
        bottom: clamp(prev.bottom - dy, 24, Math.max(24, window.innerHeight - 72)),
      }));
    };

    const handleMouseUp = (event: MouseEvent) => {
      if (!isDraggingRef.current) return;

      isDraggingRef.current = false;
      setIsDraggingLauncher(false);

      const dx = event.clientX - clickStartPosRef.current.x;
      const dy = event.clientY - clickStartPosRef.current.y;
      const distanceMoved = Math.sqrt(dx * dx + dy * dy);

      if (distanceMoved < 5) {
        if (isChatOpen) {
          handleCloseChat();
        } else {
          handleOpenChat();
        }
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [handleCloseChat, handleOpenChat, isChatOpen]);

  const handleLauncherMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    isDraggingRef.current = true;
    setIsDraggingLauncher(true);
    clickStartPosRef.current = { x: event.clientX, y: event.clientY };
    lastPointerPosRef.current = { x: event.clientX, y: event.clientY };
    event.preventDefault();
  };

  const routeWheelToMessages = React.useCallback(
    (event: WheelEvent | React.WheelEvent<HTMLDivElement>) => {
      const messagesContainer = messagesContainerRef.current;
      const panel = panelRef.current;
      if (!messagesContainer || !panel) return;

      const target = event.target as HTMLElement | null;
      if (!target) return;

      const canScrollInDirection = (element: HTMLElement) => {
        const maxScrollTop = element.scrollHeight - element.clientHeight;
        if (maxScrollTop <= 1) return false;

        if (event.deltaY > 0) {
          return element.scrollTop < maxScrollTop - 1;
        }

        if (event.deltaY < 0) {
          return element.scrollTop > 1;
        }

        return false;
      };

      const isScrollableY = (element: HTMLElement) => {
        const style = window.getComputedStyle(element);
        const overflowY = style.overflowY === 'visible' ? style.overflow : style.overflowY;
        const allowsScroll = overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay';
        return allowsScroll && element.scrollHeight > element.clientHeight + 1;
      };

      let node: HTMLElement | null = target;
      let scrollTarget: HTMLElement | null = null;

      while (node && node !== panel) {
        if (isScrollableY(node) && canScrollInDirection(node)) {
          scrollTarget = node;
          break;
        }
        node = node.parentElement;
      }

      const inHistoryLayer = Boolean(target.closest('[data-ai-scroll-container="history"]'));
      if (!scrollTarget && !inHistoryLayer && canScrollInDirection(messagesContainer)) {
        scrollTarget = messagesContainer;
      }

      event.preventDefault();

      if (scrollTarget) {
        scrollTarget.scrollTop += event.deltaY;
      }
    },
    [],
  );

  React.useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;

    const handleNativeWheel = (event: WheelEvent) => {
      routeWheelToMessages(event);
    };

    panel.addEventListener('wheel', handleNativeWheel, { capture: true, passive: false });
    return () => {
      panel.removeEventListener('wheel', handleNativeWheel, { capture: true } as EventListenerOptions);
    };
  }, [routeWheelToMessages]);

  const isLeftHalf = launcherPosition.right > windowSize.width / 2;
  const isTopHalf = launcherPosition.bottom > windowSize.height / 2;
  const isPanelVisible = isChatOpen || isChatClosing;
  const panelStyle: React.CSSProperties = {
    position: 'absolute',
    bottom: isTopHalf ? 'auto' : '80px',
    top: isTopHalf ? '80px' : 'auto',
    right: isLeftHalf ? 'auto' : '0px',
    left: isLeftHalf ? '0px' : 'auto',
    width: '400px',
    height: '540px',
    background: 'var(--c-surface)',
    backgroundColor: 'color-mix(in srgb, var(--c-surface) 85%, transparent)',
    backdropFilter: 'blur(20px)',
    border: '1px solid var(--c-border)',
    borderRadius: '16px',
    boxShadow: '0 16px 40px rgba(0,0,0,0.12), 0 4px 12px rgba(0,0,0,0.08)',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    overscrollBehavior: 'contain',
    cursor: 'default',
    animation: isChatClosing
      ? `chatClose ${CHAT_CLOSE_DURATION_MS}ms cubic-bezier(0.4, 0, 1, 1) forwards`
      : 'chatPop 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
    transformOrigin: `${isLeftHalf ? 'left' : 'right'} ${isTopHalf ? 'top' : 'bottom'}`,
    willChange: 'transform, opacity',
  };

  return (
    <div
      style={{
        position: 'fixed',
        right: launcherPosition.right,
        bottom: launcherPosition.bottom,
        width: 48,
        height: 48,
        zIndex: 1000,
      }}
    >
      <div
        onMouseDown={handleLauncherMouseDown}
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          cursor: isDraggingLauncher ? 'grabbing' : 'grab',
          touchAction: 'none',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <style>
          {`
            @keyframes chatPop {
              0% { transform: scale(0.9) translateY(10px); opacity: 0; }
              100% { transform: scale(1) translateY(0); opacity: 1; }
            }
            @keyframes chatClose {
              0% { transform: scale(1) translateY(0); opacity: 1; }
              72% { transform: scale(0.965) translateY(8px); opacity: 0.97; }
              100% { transform: scale(0.94) translateY(12px); opacity: 0; }
            }
            @keyframes typingDot {
              0%, 100% { transform: scale(1); opacity: 0.5; }
              50% { transform: scale(1.2); opacity: 1; }
            }
            @keyframes spin {
              to { transform: rotate(360deg); }
            }
            .minimal-scrollbar::-webkit-scrollbar { width: 4px; }
            .minimal-scrollbar::-webkit-scrollbar-track { background: transparent; }
            .minimal-scrollbar::-webkit-scrollbar-thumb { background: var(--c-border); border-radius: 4px; }
          `}
        </style>
        {isPanelVisible && (
          <div
            ref={panelRef}
            style={panelStyle}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div
              style={{
                padding: '16px 20px',
                borderBottom: '1px solid var(--c-border-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexShrink: 0,
                position: 'relative',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  onClick={createNewSession}
                  title={t('ai.newChat')}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--c-fg-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 26,
                    height: 26,
                    borderRadius: 7,
                    transition: 'background .1s, color .1s',
                  }}
                  onMouseEnter={(event) => applyTopIconHover(event.currentTarget)}
                  onMouseLeave={(event) => resetTopIconHover(event.currentTarget)}
                >
                  <NewChatIcon />
                </button>
                <button
                  onClick={toggleHistory}
                  title={t('ai.history.title')}
                  style={{
                    background: isHistoryOpen ? 'var(--c-elevated)' : 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: isHistoryOpen ? 'var(--c-fg)' : 'var(--c-fg-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 26,
                    height: 26,
                    borderRadius: 7,
                    transition: 'background .1s, color .1s',
                  }}
                  onMouseEnter={(event) => applyTopIconHover(event.currentTarget)}
                  onMouseLeave={(event) => resetTopIconHover(event.currentTarget, isHistoryOpen)}
                >
                  <HistoryIcon />
                </button>
              </div>
              <div
                style={{
                  position: 'absolute',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                <span
                  style={{
                    fontSize: 14,
                    fontWeight: 600,
                    color: 'var(--c-fg)',
                    maxWidth: 150,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {currentSessionTitle}
                </span>
              </div>
              <button
                onClick={handleCloseChat}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--c-fg-muted)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 26,
                  height: 26,
                  borderRadius: 7,
                  transition: 'background .1s, color .1s',
                }}
                title={t('ai.close')}
                onMouseEnter={(event) => applyTopIconHover(event.currentTarget)}
                onMouseLeave={(event) => resetTopIconHover(event.currentTarget)}
              >
                <CloseIcon />
              </button>
            </div>

            <div
              style={{
                position: 'relative',
                flex: 1,
                minHeight: 0,
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              }}
            >
              <AIConversationView
                messages={messages}
                isStreaming={isStreaming}
                copiedId={copiedId}
                appliedId={appliedId}
                onSuggestionClick={(suggestion) => {
                  void sendMessage(suggestion);
                }}
                onRetryMessage={retryMessage}
                onCopyMessage={copyMessage}
                onApplyMessage={applyMessage}
                onResolveApproval={resolveApproval}
                renderMarkdown={renderMarkdown}
                containerRef={messagesContainerRef}
              />

              {isHistoryOpen && (
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 69,
                    background: 'var(--c-surface)',
                    zIndex: 10,
                    borderBottom: '1px solid var(--c-border-subtle)',
                  }}
                >
                  <AISessionSidebar
                    sessions={historySessions}
                    currentSessionId={currentSessionId}
                    onSelectSession={switchSession}
                    onDeleteSession={deleteSession}
                    onNewChat={createNewSession}
                    width="100%"
                  />
                </div>
              )}
            </div>

            <AIComposer
              isStreaming={isStreaming}
              onSendMessage={sendMessage}
              onStopGeneration={stopGeneration}
              selectedModelMode={selectedModelMode}
              onSelectModelMode={setSelectedModelMode}
              appContext={appContext}
              messagesContainerRef={messagesContainerRef}
              autoFocusToken={`${focusToken}:${currentSessionId}`}
            />
          </div>
        )}

        <LauncherButton
          isDragging={isDraggingLauncher}
          title={t('ai.openWorkspace')}
        />
      </div>
    </div>
  );
};

const LauncherButton: React.FC<{
  isDragging: boolean;
  title: string;
}> = ({ isDragging, title }) => {
  const [isHovered, setIsHovered] = React.useState(false);

  return (
    <button
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      style={{
        width: '100%',
        height: '100%',
        borderRadius: 999,
        background: 'var(--c-surface)',
        border: '1px solid var(--c-border)',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: isHovered && !isDragging ? '0 6px 20px rgba(0, 0, 0, 0.12)' : '0 2px 8px rgba(0, 0, 0, 0.08)',
        transition: 'all 0.2s ease',
        transform: isHovered && !isDragging ? 'scale(1.05)' : 'scale(1)',
      }}
      title={title}
      type="button"
    >
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="var(--c-fg)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{
          transition: 'transform 0.2s ease',
          transform: isHovered ? 'scale(1.1)' : 'scale(1)',
        }}
      >
        <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
      </svg>
    </button>
  );
};

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

// Icons
const HistoryIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10"/>
    <polyline points="12 6 12 12 16 14"/>
  </svg>
);

const NewChatIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 5v14" />
    <path d="M5 12h14" />
  </svg>
);

const CloseIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18"/>
    <line x1="6" y1="6" x2="18" y2="18"/>
  </svg>
);
