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
  const {
    messages,
    isStreaming,
    currentSessionId,
    currentSessionTitle,
    historySessions,
    isChatOpen,
    isHistoryOpen,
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
    resolveApproval,
  } = actions;

  const [launcherPosition, setLauncherPosition] = React.useState({ right: 24, bottom: 24 });
  const [windowSize, setWindowSize] = React.useState({
    width: window.innerWidth,
    height: window.innerHeight,
  });
  const [isDraggingLauncher, setIsDraggingLauncher] = React.useState(false);
  const [isChatClosing, setIsChatClosing] = React.useState(false);
  const [isHovered, setIsHovered] = React.useState(false);
  const [isBlinking, setIsBlinking] = React.useState(false);
  const [lookX, setLookX] = React.useState(0);
  const [lookY, setLookY] = React.useState(0);
  const [focusToken, setFocusToken] = React.useState(0);
  const isDraggingRef = React.useRef(false);
  const clickStartPosRef = React.useRef({ x: 0, y: 0 });
  const lastPointerPosRef = React.useRef({ x: 0, y: 0 });
  const messagesContainerRef = React.useRef<HTMLDivElement | null>(null);
  const blinkTimeoutRef = React.useRef<number | null>(null);

  const handleOpenChat = React.useCallback(() => {
    setIsChatClosing(false);
    openChat();
    setFocusToken((value) => value + 1);
  }, [openChat]);

  const handleCloseChat = React.useCallback(() => {
    setIsChatClosing(true);
    window.setTimeout(() => {
      closeChat();
      setIsChatClosing(false);
    }, 250);
  }, [closeChat]);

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
    const updateGaze = () => {
      const dx = window.innerWidth - launcherPosition.right - window.innerWidth / 2;
      const dy = window.innerHeight - launcherPosition.bottom - window.innerHeight / 2;
      const distance = Math.sqrt(dx * dx + dy * dy);
      if (distance === 0) return;

      const maxShift = 1.5;
      setLookX((dx / distance) * maxShift);
      setLookY((dy / distance) * maxShift);
    };

    const handleMouseMove = (event: MouseEvent) => {
      if (!isDraggingRef.current) return;

      const dx = event.clientX - lastPointerPosRef.current.x;
      const dy = event.clientY - lastPointerPosRef.current.y;
      lastPointerPosRef.current = { x: event.clientX, y: event.clientY };

      setLauncherPosition((prev) => ({
        right: clamp(prev.right - dx, 24, Math.max(24, window.innerWidth - 72)),
        bottom: clamp(prev.bottom - dy, 24, Math.max(24, window.innerHeight - 72)),
      }));
      updateGaze();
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

    updateGaze();

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [handleCloseChat, handleOpenChat, isChatOpen]);

  React.useEffect(() => {
    const blinkLoop = () => {
      setIsBlinking(true);
      window.setTimeout(() => setIsBlinking(false), 150);

      if (Math.random() > 0.85) {
        window.setTimeout(() => {
          setIsBlinking(true);
          window.setTimeout(() => setIsBlinking(false), 150);
        }, 250);
      }

      blinkTimeoutRef.current = window.setTimeout(blinkLoop, 3000 + Math.random() * 6000);
    };

    blinkTimeoutRef.current = window.setTimeout(blinkLoop, 1500);
    return () => {
      if (blinkTimeoutRef.current !== null) {
        window.clearTimeout(blinkTimeoutRef.current);
      }
    };
  }, []);

  const handleLauncherMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    isDraggingRef.current = true;
    setIsDraggingLauncher(true);
    clickStartPosRef.current = { x: event.clientX, y: event.clientY };
    lastPointerPosRef.current = { x: event.clientX, y: event.clientY };
    event.preventDefault();
  };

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
    cursor: 'default',
    animation: isChatClosing
      ? 'chatClose 0.25s cubic-bezier(0.4, 0, 0.2, 1) forwards'
      : 'chatPop 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
    transformOrigin: `${isLeftHalf ? 'left' : 'right'} ${isTopHalf ? 'top' : 'bottom'}`,
  };

  return (
    <div
      style={{
        position: 'fixed',
        right: launcherPosition.right,
        bottom: launcherPosition.bottom,
        width: 60,
        height: 70,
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
            @keyframes bustBreath {
              0%, 100% { transform: translateY(0) scale(1); }
              50% { transform: translateY(0.6px) scale(0.995); }
            }
            @keyframes ringSpin {
              0% { transform: rotate(-15deg) scale(1); opacity: 0.3; }
              50% { transform: rotate(-10deg) scale(1.02); opacity: 0.6; }
              100% { transform: rotate(-15deg) scale(1); opacity: 0.3; }
            }
            @keyframes chatPop {
              0% { transform: scale(0.9) translateY(10px); opacity: 0; }
              100% { transform: scale(1) translateY(0); opacity: 1; }
            }
            @keyframes chatClose {
              0% { transform: scale(1) translateY(0); }
              100% { transform: scale(0.9) translateY(10px); }
            }
            @keyframes typingDot {
              0%, 100% { transform: scale(1); opacity: 0.5; }
              50% { transform: scale(1.2); opacity: 1; }
            }
            .minimal-scrollbar::-webkit-scrollbar { width: 4px; }
            .minimal-scrollbar::-webkit-scrollbar-track { background: transparent; }
            .minimal-scrollbar::-webkit-scrollbar-thumb { background: var(--c-border); border-radius: 4px; }
          `}
        </style>
        {isPanelVisible && (
          <div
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
                  title="新建对话"
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--c-fg-muted)',
                    display: 'flex',
                    padding: 4,
                    borderRadius: 4,
                  }}
                >
                  <NewChatIcon />
                </button>
                <button
                  onClick={toggleHistory}
                  title="历史对话"
                  style={{
                    background: isHistoryOpen ? 'var(--c-elevated)' : 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: isHistoryOpen ? 'var(--c-fg)' : 'var(--c-fg-muted)',
                    display: 'flex',
                    padding: 4,
                    borderRadius: 4,
                  }}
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
                  padding: 4,
                }}
                title="关闭"
              >
                <CloseIcon />
              </button>
            </div>

            <div style={{ position: 'relative', flex: 1, overflow: 'hidden' }}>
              <AIConversationView
                messages={messages}
                isStreaming={isStreaming}
                copiedId={copiedId}
                appliedId={appliedId}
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
              appContext={appContext}
              messagesContainerRef={messagesContainerRef}
              autoFocusToken={`${focusToken}:${currentSessionId}`}
            />
          </div>
        )}

        <LauncherButton
          isDragging={isDraggingLauncher}
          isHovered={isHovered}
          isBlinking={isBlinking}
          lookX={lookX}
          lookY={lookY}
          onHoverChange={setIsHovered}
        />
      </div>
    </div>
  );
};

const LauncherButton: React.FC<{
  isDragging: boolean;
  isHovered: boolean;
  isBlinking: boolean;
  lookX: number;
  lookY: number;
  onHoverChange: (value: boolean) => void;
}> = ({ isDragging, isHovered, isBlinking, lookX, lookY, onHoverChange }) => {
  return (
    <div
      onMouseEnter={() => onHoverChange(true)}
      onMouseLeave={() => onHoverChange(false)}
      style={{
        width: '100%',
        height: '100%',
        animation: isDragging ? 'none' : 'bustBreath 6s ease-in-out infinite',
        transformOrigin: 'bottom center',
      }}
    >
      <svg
        viewBox="0 0 60 70"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        style={{
          width: '100%',
          height: '100%',
          filter: isDragging
            ? 'drop-shadow(0px 12px 24px rgba(0,0,0,0.15))'
            : isHovered
              ? 'drop-shadow(0px 12px 22px rgba(0,0,0,0.12))'
              : 'drop-shadow(0px 8px 16px rgba(0,0,0,0.06))',
          transition: 'filter 0.2s ease',
        }}
      >
        <ellipse
          cx="30"
          cy="28"
          rx="26"
          ry="6"
          fill="none"
          stroke="#18181B"
          strokeWidth="1"
          strokeDasharray="4 4"
          style={{ animation: 'ringSpin 8s ease-in-out infinite', transformOrigin: '30px 28px' }}
        />
        <path
          d="M 6 68 C 12 60, 22 58, 24 52 C 16 48, 12 40, 12 30 C 12 16, 20 10, 30 10 C 40 10, 48 16, 48 30 C 48 40, 44 48, 36 52 C 38 58, 48 60, 54 68 Z"
          fill="var(--c-surface)"
          stroke="var(--c-fg)"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <g style={{ transform: `translate(${lookX}px, ${lookY}px)`, transition: 'transform 0.1s linear' }}>
          <path
            d="M 20 22 Q 25 19 30 24 L 30 36 L 33 36"
            stroke="var(--c-fg)"
            strokeWidth="1.5"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M 35 22 Q 38 20 41 22" stroke="var(--c-fg)" strokeWidth="1.5" fill="none" strokeLinecap="round" />
          <ellipse cx="23" cy="27" rx="1.5" ry={isBlinking ? 0.1 : 1.5} fill="var(--c-fg)" style={{ transition: 'ry 0.15s ease' }} />
          <ellipse cx="37" cy="27" rx="1.5" ry={isBlinking ? 0.1 : 1.5} fill="var(--c-fg)" style={{ transition: 'ry 0.15s ease' }} />
          <path d="M 27 44 Q 30 46 33 44" stroke="var(--c-fg)" strokeWidth="1.5" fill="none" strokeLinecap="round" />
        </g>
      </svg>
    </div>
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
