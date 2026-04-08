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
    isLoading,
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

  // Collapsed dock
  if (!isChatOpen) {
    return (
      <div
        style={{
          height: '100%',
          display: 'flex',
          alignItems: 'stretch',
          justifyContent: 'center',
          background: 'var(--c-surface)',
          borderLeft: '1px solid var(--c-border)',
        }}
      >
        <LauncherButton onClick={openChat} />
      </div>
    );
  }

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--c-surface)',
        borderLeft: '1px solid var(--c-border)',
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '12px 16px',
          borderBottom: '1px solid var(--c-border)',
          background: 'var(--c-elevated)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--c-fg)' }}>
            {currentSessionTitle}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            onClick={toggleHistory}
            style={{
              padding: '6px 10px',
              borderRadius: 8,
              border: 'none',
              background: isHistoryOpen ? 'var(--c-fg)' : 'transparent',
              color: isHistoryOpen ? 'var(--c-surface)' : 'var(--c-fg-muted)',
              fontSize: 12,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <HistoryIcon />
            历史
          </button>
          <button
            onClick={closeChat}
            style={{
              padding: 6,
              borderRadius: 8,
              border: 'none',
              background: 'transparent',
              color: 'var(--c-fg-muted)',
              cursor: 'pointer',
            }}
          >
            <CloseIcon />
          </button>
        </div>
      </div>

      {/* Body */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        {/* Sidebar - History */}
        {isHistoryOpen && (
          <AISessionSidebar
            sessions={historySessions}
            currentSessionId={currentSessionId}
            onSelectSession={switchSession}
            onDeleteSession={deleteSession}
            onNewChat={createNewSession}
          />
        )}

        {/* Conversation View */}
        <AIConversationView
          messages={messages}
          isStreaming={isStreaming}
          isLoading={isLoading}
          copiedId={copiedId}
          appliedId={appliedId}
          onSendMessage={sendMessage}
          onStopGeneration={stopGeneration}
          onRetryMessage={retryMessage}
          onCopyMessage={copyMessage}
          onApplyMessage={applyMessage}
          onResolveApproval={resolveApproval}
          renderMarkdown={renderMarkdown}
          appContext={appContext}
        />
      </div>
    </div>
  );
};

// Launcher Button (when chat is closed)
const LauncherButton: React.FC<{ onClick: () => void }> = ({ onClick }) => {
  const [isHovered, setIsHovered] = React.useState(false);

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '100%',
      }}
    >
      <button
        onClick={onClick}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        style={{
          width: 44,
          height: 44,
          borderRadius: 12,
          background: 'var(--c-fg)',
          border: 'none',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 4px 16px rgba(0,0,0,0.12)',
          transition: 'transform 0.2s, box-shadow 0.2s',
          transform: isHovered ? 'scale(1.06)' : 'scale(1)',
        }}
        title="打开 AI 工作区"
      >
        <SparkleIcon />
      </button>
    </div>
  );
};

// Icons
const HistoryIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10"/>
    <polyline points="12 6 12 12 16 14"/>
  </svg>
);

const CloseIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18"/>
    <line x1="6" y1="6" x2="18" y2="18"/>
  </svg>
);

const SparkleIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3L13.5 8.5L19 10L13.5 11.5L12 17L10.5 11.5L5 10L10.5 8.5L12 3Z"/>
  </svg>
);
