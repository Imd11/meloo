import React from 'react';
import type { ChatSession } from '../../lib/chatDB';
import { useI18n } from '../../i18n';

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
  const { t } = useI18n();

  const applySessionHover = (button: HTMLButtonElement) => {
    button.style.background = 'var(--c-elevated)';
    button.style.borderColor = 'var(--c-border)';
  };

  const resetSessionHover = (button: HTMLButtonElement, active: boolean) => {
    button.style.background = active ? 'var(--c-elevated)' : 'transparent';
    button.style.borderColor = active ? 'var(--c-border)' : 'transparent';
  };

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
        {t('ai.history.title')}
      </div>

      {sessions.length === 0 ? (
        <div style={{ textAlign: 'center', color: 'var(--c-fg-subtle)', padding: 20 }}>{t('ai.history.empty')}</div>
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
              transition: 'background .1s, border-color .1s',
            }}
            onMouseEnter={(event) => applySessionHover(event.currentTarget)}
            onMouseLeave={(event) => resetSessionHover(event.currentTarget, session.id === currentSessionId)}
          >
            <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--c-fg)', marginBottom: 4 }}>
              {session.title || t('ai.newChat')}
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
