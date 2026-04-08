/**
 * AIUserMessage - 用户消息
 *
 * DeepTutor 风格：右侧气泡，轻量设计
 */

import React from 'react';
import type { ChatMessage } from '../../lib/chatDB';

interface AIUserMessageProps {
  message: ChatMessage;
  messageIndex: number;
}

export const AIUserMessage: React.FC<AIUserMessageProps> = ({
  message,
  messageIndex,
}) => {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'flex-end',
        paddingLeft: 48,
      }}
    >
      <div
        style={{
          maxWidth: '80%',
          background: 'var(--c-fg)',
          color: 'var(--c-surface)',
          borderRadius: '18px 18px 4px 18px',
          padding: '12px 16px',
          fontSize: 14,
          lineHeight: 1.6,
          wordBreak: 'break-word',
          boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
        }}
      >
        <div>{message.text}</div>
      </div>
    </div>
  );
};
