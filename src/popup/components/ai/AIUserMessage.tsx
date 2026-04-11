import React from 'react';
import type { ChatMessage } from '../../lib/chatDB';

interface AIUserMessageProps {
  message: ChatMessage;
  messageIndex: number;
}

export const AIUserMessage: React.FC<AIUserMessageProps> = ({
  message,
  messageIndex: _messageIndex,
}) => {
  return (
    <div
      style={{
        padding: '10px 14px',
        borderRadius: 12,
        fontSize: 13,
        lineHeight: 1.6,
        color: 'var(--c-fg)',
        background: 'var(--c-accent-muted)',
        borderBottomRightRadius: 4,
        whiteSpace: 'pre-wrap',
      }}
    >
      {message.text}
    </div>
  );
};
