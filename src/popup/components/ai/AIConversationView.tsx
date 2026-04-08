/**
 * AIConversationView - 对话视图
 *
 * DeepTutor 风格：
 * - 清晰的消息间距
 * - 自动滚动逻辑（克制）
 * - 空状态支持建议点击
 * - 消息间分隔
 */

import React, { useRef, useEffect, useState } from 'react';
import type { ChatMessage } from '../../lib/chatDB';
import type { AgentApprovalRequest } from '../../lib/agentRuntime';
import { AIUserMessage } from './AIUserMessage';
import { AIAssistantMessage } from './AIAssistantMessage';
import { AIComposer } from './AIComposer';
import { AIEmptyState } from './AIEmptyState';

interface AIConversationViewProps {
  messages: ChatMessage[];
  isStreaming: boolean;
  isLoading: boolean;
  copiedId: number | null;
  appliedId: number | null;
  onSendMessage: (content: string) => Promise<void>;
  onStopGeneration: () => void;
  onRetryMessage: (messageIndex: number) => Promise<void>;
  onCopyMessage: (content: string, messageId: number) => void;
  onApplyMessage: (content: string, messageId: number) => void;
  onResolveApproval: (
    messageIndex: number,
    approval: AgentApprovalRequest,
    status: 'accepted' | 'rejected'
  ) => Promise<void>;
  renderMarkdown: (content: string) => { __html: string };
  appContext: any;
}

export const AIConversationView: React.FC<AIConversationViewProps> = ({
  messages,
  isStreaming,
  isLoading,
  copiedId,
  appliedId,
  onSendMessage,
  onStopGeneration,
  onRetryMessage,
  onCopyMessage,
  onApplyMessage,
  onResolveApproval,
  renderMarkdown,
  appContext,
}) => {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const isUserScrolling = useRef(false);
  const lastMessageCountRef = useRef(messages.length);

  // Auto-scroll to bottom when new messages arrive (only if user is at bottom)
  useEffect(() => {
    if (isUserScrolling.current) return;

    // Only auto-scroll if a new message was added (not on content update)
    if (messages.length > lastMessageCountRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
    lastMessageCountRef.current = messages.length;
  }, [messages.length]);

  // Detect user scroll
  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;

    const handleScroll = () => {
      const { scrollTop, scrollHeight, clientHeight } = container;
      const distanceFromBottom = scrollHeight - scrollTop - clientHeight;
      // Consider "at bottom" if within 50px
      isUserScrolling.current = distanceFromBottom > 50;
    };

    container.addEventListener('scroll', handleScroll, { passive: true });
    return () => container.removeEventListener('scroll', handleScroll);
  }, []);

  // Handle suggestion click
  const handleSuggestionClick = async (suggestion: string) => {
    await onSendMessage(suggestion);
  };

  const hasMessages = messages.length > 0;

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Messages Area */}
      <div
        ref={messagesContainerRef}
        style={{
          flex: 1,
          overflowY: 'auto',
          scrollbarGutter: 'stable',
        }}
      >
        {!hasMessages ? (
          <AIEmptyState onSuggestionClick={handleSuggestionClick} />
        ) : (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 24,
              padding: '20px 20px 40px',
            }}
          >
            {messages.map((message, index) => {
              const isUser = message.role === 'user';

              // Determine spacing - add extra space before assistant messages after user messages
              const prevMessage = index > 0 ? messages[index - 1] : null;
              const needsExtraSpace = !isUser && prevMessage?.role === 'user';

              if (isUser) {
                return (
                  <div
                    key={`user-${index}`}
                    style={{
                      paddingTop: needsExtraSpace ? 8 : 0,
                    }}
                  >
                    <AIUserMessage
                      message={message}
                      messageIndex={index}
                    />
                  </div>
                );
              }

              const isLastAssistant = index === messages.length - 1;
              const isStreamingThis = isLastAssistant && isStreaming;

              return (
                <div
                  key={`assistant-${index}`}
                  style={{
                    paddingTop: needsExtraSpace ? 8 : 0,
                  }}
                >
                  <AIAssistantMessage
                    message={message}
                    messageIndex={index}
                    isStreaming={isStreamingThis}
                    isCopied={copiedId === index}
                    isApplied={appliedId === index}
                    onCopy={() => onCopyMessage(message.text, index)}
                    onApply={() => onApplyMessage(message.text, index)}
                    onRetry={() => onRetryMessage(index)}
                    onResolveApproval={(approval, status) =>
                      onResolveApproval(index, approval, status)
                    }
                    renderMarkdown={renderMarkdown}
                  />
                </div>
              );
            })}
            <div ref={messagesEndRef} style={{ height: 1 }} />
          </div>
        )}
      </div>

      {/* Composer - Fixed at bottom */}
      <AIComposer
        isStreaming={isStreaming}
        onSendMessage={onSendMessage}
        onStopGeneration={onStopGeneration}
        appContext={appContext}
      />
    </div>
  );
};
