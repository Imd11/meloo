import React from 'react';
import type { ChatSession } from '../../lib/chatDB';

interface AISessionSidebarProps {
  sessions: ChatSession[];
  currentSessionId: string;
  onSelectSession: (session: ChatSession) => void;
  onDeleteSession: (sessionId: string) => Promise<void>;
  onNewChat: () => void;
  width?: number | string;
}

export const AISessionSidebar: React.FC<AISessionSidebarProps> = ({
  sessions,
  currentSessionId,
  onSelectSession,
  onDeleteSession: _onDeleteSession,
  onNewChat: _onNewChat,
  width = '100%',
}) => {
  return (
    <div
      data-ai-scroll-container="history"
      style={{
        width,
        height: '100%',
        background: 'var(--c-surface)',
        overflowY: 'auto',
        overscrollBehavior: 'contain',
        padding: 12,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
      className="minimal-scrollbar"
    >
      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--c-fg-muted)', padding: '4px 8px' }}>
        对话历史
      </div>

      {sessions.length === 0 ? (
        <div style={{ textAlign: 'center', color: 'var(--c-fg-subtle)', padding: 20 }}>暂无历史记录</div>
      ) : (
        sessions.map((session) => (
          <button
            key={session.id}
            onClick={() => onSelectSession(session)}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              width: '100%',
              padding: '10px 12px',
              background: session.id === currentSessionId ? 'var(--c-elevated)' : 'transparent',
              border: '1px solid',
              borderColor: session.id === currentSessionId ? 'var(--c-border)' : 'transparent',
              borderRadius: 8,
              cursor: 'pointer',
            }}
          >
            <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--c-fg)', marginBottom: 4 }}>
              {session.title || '新对话'}
            </span>
            <span style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>
              {new Date(session.updatedAt).toLocaleString()}
            </span>
          </button>
        ))
      )}
    </div>
  );
};
