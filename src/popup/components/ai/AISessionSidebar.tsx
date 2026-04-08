/**
 * AISessionSidebar - 左侧会话历史列表
 *
 * DeepTutor 风格：
 * - 窄栏设计
 * - 新建对话按钮置顶
 * - 会话列表带标题、时间、预览
 * - 当前会话高亮
 * - 悬停显示删除按钮
 */

import React, { useState } from 'react';
import type { ChatSession } from '../../lib/chatDB';

interface AISessionSidebarProps {
  sessions: ChatSession[];
  currentSessionId: string;
  onSelectSession: (session: ChatSession) => void;
  onDeleteSession: (sessionId: string) => Promise<void>;
  onNewChat: () => void;
}

export const AISessionSidebar: React.FC<AISessionSidebarProps> = ({
  sessions,
  currentSessionId,
  onSelectSession,
  onDeleteSession,
  onNewChat,
}) => {
  return (
    <div
      style={{
        width: 220,
        height: '100%',
        background: 'var(--c-elevated)',
        borderRight: '1px solid var(--c-border)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Header */}
      <div
        style={{
          padding: '14px 14px 10px',
          borderBottom: '1px solid var(--c-border)',
        }}
      >
        <div
          style={{
            fontSize: 11,
            fontWeight: 600,
            color: 'var(--c-fg-muted)',
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
            marginBottom: 10,
          }}
        >
          对话历史
        </div>

        {/* New Chat Button */}
        <button
          onClick={onNewChat}
          style={{
            width: '100%',
            padding: '10px 12px',
            borderRadius: 10,
            border: '1px dashed var(--c-border)',
            background: 'transparent',
            color: 'var(--c-fg-muted)',
            fontSize: 13,
            fontWeight: 500,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            transition: 'all 0.15s',
          }}
          onMouseEnter={(e) => {
            (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--c-fg-muted)';
            (e.currentTarget as HTMLButtonElement).style.color = 'var(--c-fg)';
            (e.currentTarget as HTMLButtonElement).style.background = 'var(--c-surface)';
          }}
          onMouseLeave={(e) => {
            (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--c-border)';
            (e.currentTarget as HTMLButtonElement).style.color = 'var(--c-fg-muted)';
            (e.currentTarget as HTMLButtonElement).style.background = 'transparent';
          }}
        >
          <PlusIcon />
          新对话
        </button>
      </div>

      {/* Session List */}
      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '8px 8px',
        }}
      >
        {sessions.length === 0 ? (
          <div
            style={{
              padding: 24,
              textAlign: 'center',
              fontSize: 12,
              color: 'var(--c-fg-muted)',
            }}
          >
            <div style={{ marginBottom: 8, opacity: 0.5 }}>💬</div>
            暂无会话历史
            <br />
            <span style={{ fontSize: 11, opacity: 0.7 }}>
              开始新对话吧
            </span>
          </div>
        ) : (
          sessions.map((session) => {
            const isActive = session.id === currentSessionId;
            return (
              <SessionItem
                key={session.id}
                session={session}
                isActive={isActive}
                onSelect={() => onSelectSession(session)}
                onDelete={() => onDeleteSession(session.id)}
              />
            );
          })
        )}
      </div>
    </div>
  );
};

// Session Item
const SessionItem: React.FC<{
  session: ChatSession;
  isActive: boolean;
  onSelect: () => void;
  onDelete: () => void;
}> = ({ session, isActive, onSelect, onDelete }) => {
  const [isHovered, setIsHovered] = useState(false);

  const preview = session.messages
    .filter((m) => m.role === 'user')
    .pop()?.text?.slice(0, 40) || '新对话';

  const time = formatRelativeTime(session.updatedAt);

  return (
    <div
      onClick={onSelect}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      style={{
        position: 'relative',
        padding: '10px 12px',
        marginBottom: 4,
        borderRadius: 10,
        background: isActive
          ? 'var(--c-fg)'
          : isHovered
          ? 'var(--c-surface)'
          : 'transparent',
        color: isActive ? 'var(--c-surface)' : 'var(--c-fg)',
        cursor: 'pointer',
        transition: 'background 0.12s',
      }}
    >
      {/* Title Row */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: 4,
        }}
      >
        <div
          style={{
            fontSize: 13,
            fontWeight: 500,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            flex: 1,
          }}
        >
          {session.title || '新对话'}
        </div>

        {/* Delete button - visible on hover */}
        {isHovered && !isActive && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            style={{
              padding: 4,
              borderRadius: 4,
              border: 'none',
              background: 'transparent',
              color: 'var(--c-fg-muted)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'color 0.1s',
            }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLButtonElement).style.color = 'var(--c-danger)';
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLButtonElement).style.color = 'var(--c-fg-muted)';
            }}
          >
            <DeleteIcon />
          </button>
        )}
      </div>

      {/* Preview */}
      <div
        style={{
          fontSize: 11.5,
          color: isActive ? 'rgba(255,255,255,0.7)' : 'var(--c-fg-muted)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          marginBottom: 4,
        }}
      >
        {preview}
      </div>

      {/* Time */}
      <div
        style={{
          fontSize: 10,
          color: isActive ? 'rgba(255,255,255,0.5)' : 'var(--c-fg-subtle)',
        }}
      >
        {time}
      </div>

      {/* Active indicator */}
      {isActive && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: '50%',
            transform: 'translateY(-50%)',
            width: 3,
            height: 20,
            borderRadius: 2,
            background: 'var(--c-link)',
          }}
        />
      )}
    </div>
  );
};

// Icons
const PlusIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
    <line x1="12" y1="5" x2="12" y2="19"/>
    <line x1="5" y1="12" x2="19" y2="12"/>
  </svg>
);

const DeleteIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="3 6 5 6 21 6"/>
    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
  </svg>
);

const formatRelativeTime = (timestamp: number): string => {
  const now = Date.now();
  const diff = now - timestamp;
  const seconds = Math.floor(diff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (days > 7) {
    return new Date(timestamp).toLocaleDateString('zh-CN', {
      month: 'short',
      day: 'numeric',
    });
  }
  if (days > 0) return `${days}天前`;
  if (hours > 0) return `${hours}小时前`;
  if (minutes > 0) return `${minutes}分钟前`;
  return '刚刚';
};
