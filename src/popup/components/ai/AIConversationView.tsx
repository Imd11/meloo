/**
 * AIConversationView - 对话视图
 *
 * 保留旧 Mascot 对话框壳内的消息区布局，
 * 只替换消息内容本身的渲染实现。
 */

import React, { useRef, useEffect, useLayoutEffect } from 'react';
import type { ChatMessage } from '../../lib/chatDB';
import type { AgentApprovalRequest } from '../../lib/agentRuntime';
import { AIUserMessage } from './AIUserMessage';
import { AIAssistantMessage } from './AIAssistantMessage';
import { AIEmptyState } from './AIEmptyState';

interface AIConversationViewProps {
  messages: ChatMessage[];
  isStreaming: boolean;
  copiedId: number | null;
  appliedId: number | null;
  onRetryMessage: (messageIndex: number) => Promise<void>;
  onCopyMessage: (content: string, messageId: number) => void;
  onApplyMessage: (content: string, messageId: number) => void;
  onResolveApproval: (
    messageIndex: number,
    approval: AgentApprovalRequest,
    status: 'accepted' | 'rejected'
  ) => Promise<void>;
  onSuggestionClick?: (suggestion: string) => void;
  renderMarkdown: (content: string) => { __html: string };
  containerRef?: React.MutableRefObject<HTMLDivElement | null>;
}

const PINNED_REPLY_RESERVE_HEIGHT = 180;
const PINNED_USER_TOP_OFFSET = 12;
const PINNED_SCROLL_DURATION_MS = 180;

export const AIConversationView: React.FC<AIConversationViewProps> = ({
  messages,
  isStreaming,
  copiedId,
  appliedId,
  onRetryMessage,
  onCopyMessage,
  onApplyMessage,
  onResolveApproval,
  onSuggestionClick,
  renderMarkdown,
  containerRef,
}) => {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const scrollAnimationFrameRef = useRef<number | null>(null);
  const pinReleaseTimeoutRef = useRef<number | null>(null);
  const pinUserMessageRef = useRef(false);
  const pendingPinUserMessageRef = useRef(false);
  const isUserScrolling = useRef(false);
  const lastMessageCountRef = useRef(messages.length);
  const previousMessageLengthRef = useRef(messages.length);

  const setMessagesContainerRef = (node: HTMLDivElement | null) => {
    messagesContainerRef.current = node;
    if (containerRef) {
      containerRef.current = node;
    }
  };

  const stopScrollAnimation = () => {
    if (scrollAnimationFrameRef.current !== null) {
      cancelAnimationFrame(scrollAnimationFrameRef.current);
      scrollAnimationFrameRef.current = null;
    }
  };

  const clearPinReleaseTimeout = () => {
    if (pinReleaseTimeoutRef.current !== null) {
      clearTimeout(pinReleaseTimeoutRef.current);
      pinReleaseTimeoutRef.current = null;
    }
  };

  const schedulePinRelease = (delay = PINNED_SCROLL_DURATION_MS + 24) => {
    clearPinReleaseTimeout();
    pinReleaseTimeoutRef.current = window.setTimeout(() => {
      pinUserMessageRef.current = false;
      pinReleaseTimeoutRef.current = null;
    }, delay);
  };

  const animateContainerScroll = (targetTop: number, duration = PINNED_SCROLL_DURATION_MS) => {
    const container = messagesContainerRef.current;
    if (!container) return;

    stopScrollAnimation();

    const startTop = container.scrollTop;
    const maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
    const clampedTarget = Math.max(0, Math.min(targetTop, maxTop));

    if (Math.abs(clampedTarget - startTop) < 1) {
      container.scrollTop = clampedTarget;
      return;
    }

    const startTime = performance.now();
    const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const eased = easeOutCubic(progress);
      container.scrollTop = startTop + (clampedTarget - startTop) * eased;

      if (progress < 1) {
        scrollAnimationFrameRef.current = requestAnimationFrame(tick);
      } else {
        scrollAnimationFrameRef.current = null;
      }
    };

    scrollAnimationFrameRef.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    return () => {
      stopScrollAnimation();
      clearPinReleaseTimeout();
    };
  }, []);

  const scrollMessagesToBottom = (behavior: ScrollBehavior = 'smooth') => {
    messagesEndRef.current?.scrollIntoView({ behavior, block: 'end' });
  };

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    if (!messagesContainerRef.current || isUserScrolling.current || pinUserMessageRef.current) return;
    if (messages.length > lastMessageCountRef.current) {
      scrollMessagesToBottom('smooth');
    }
    lastMessageCountRef.current = messages.length;
  }, [messages.length]);

  // Detect user scroll
  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;

    const handleScroll = () => {
      const { scrollTop, scrollHeight, clientHeight } = container;
      const isAtBottom = scrollHeight - scrollTop - clientHeight < 10;
      isUserScrolling.current = !isAtBottom;
    };

    container.addEventListener('scroll', handleScroll, { passive: true });
    return () => container.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    const previousLength = previousMessageLengthRef.current;
    if (messages.length > previousLength && messages.length >= 2) {
      const lastMessage = messages[messages.length - 1];
      const previousMessage = messages[messages.length - 2];
      if (lastMessage?.role === 'ai' && previousMessage?.role === 'user') {
        isUserScrolling.current = false;
        clearPinReleaseTimeout();
        pinUserMessageRef.current = true;
        pendingPinUserMessageRef.current = true;
      }
    }
    previousMessageLengthRef.current = messages.length;
  }, [messages]);

  useLayoutEffect(() => {
    if (!pendingPinUserMessageRef.current || !messagesContainerRef.current) return;

    const msgElements = messagesContainerRef.current.querySelectorAll('.chat-bubble-user');
    if (msgElements.length === 0) {
      pendingPinUserMessageRef.current = false;
      return;
    }

    const lastUserMsg = msgElements[msgElements.length - 1] as HTMLElement;
    animateContainerScroll(lastUserMsg.offsetTop - PINNED_USER_TOP_OFFSET);
    schedulePinRelease();
    pendingPinUserMessageRef.current = false;
  }, [messages]);

  // Old Mascot behavior: keep following the bottom while the last assistant message is streaming.
  useEffect(() => {
    if (!messagesContainerRef.current || isUserScrolling.current || pinUserMessageRef.current) return;

    const lastMessage = messages[messages.length - 1];
    if (isStreaming && lastMessage?.role === 'ai') {
      scrollMessagesToBottom('smooth');
    }
  }, [messages, isStreaming]);

  return (
    <div
      style={{
        position: 'relative',
        flex: 1,
        height: '100%',
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      <div
        ref={setMessagesContainerRef}
        className="minimal-scrollbar"
        data-ai-scroll-container="messages"
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          padding: '18px 18px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
          scrollBehavior: 'smooth',
        }}
      >
        {messages.length === 0 ? (
          <AIEmptyState onSuggestionClick={onSuggestionClick} />
        ) : messages.map((message, index) => {
          const isUser = message.role === 'user';
          const isLastAssistant = index === messages.length - 1;
          const isStreamingThis = !isUser && isLastAssistant && isStreaming;
          const isPinnedStreamingAssistant = isStreamingThis;
          const isPinnedStreamingUser =
            isUser &&
            index === messages.length - 2 &&
            messages[messages.length - 1]?.role === 'ai' &&
            isStreaming;

          return (
            <div
              key={`${message.role}-${index}`}
              className={isUser ? 'chat-bubble-user' : undefined}
              style={{
                alignSelf: isUser ? 'flex-end' : 'flex-start',
                maxWidth: isUser ? '85%' : '100%',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
                width: isUser ? 'auto' : '100%',
                minHeight: isPinnedStreamingAssistant ? `${PINNED_REPLY_RESERVE_HEIGHT}px` : undefined,
                position: isPinnedStreamingUser ? 'sticky' : 'relative',
                top: isPinnedStreamingUser ? `${PINNED_USER_TOP_OFFSET}px` : undefined,
                zIndex: isPinnedStreamingUser ? 2 : undefined,
              }}
            >
              {isUser ? (
                <AIUserMessage message={message} messageIndex={index} />
              ) : (
                <AIAssistantMessage
                  message={message}
                  messageIndex={index}
                  isStreaming={isStreamingThis}
                  isCopied={copiedId === index}
                  isApplied={appliedId === index}
                  onCopy={() => onCopyMessage(message.text, index)}
                  onApply={() => onApplyMessage(message.text, index)}
                  onRetry={() => onRetryMessage(index)}
                  onResolveApproval={(approval, status) => onResolveApproval(index, approval, status)}
                  renderMarkdown={renderMarkdown}
                  thinkingStartTime={message.thinkingStartTime}
                />
              )}
            </div>
          );
        })}
        <div ref={messagesEndRef} style={{ height: 1 }} />
      </div>
    </div>
  );
};
