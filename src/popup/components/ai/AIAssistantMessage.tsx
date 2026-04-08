/**
 * AIAssistantMessage - AI 消息
 *
 * DeepTutor 风格：
 * - 正文优先的阅读体验
 * - 清晰的 Markdown 排版
 * - 独立的 Thinking 展示区
 * - 工具执行轨迹嵌入
 * - 审批卡片嵌入
 */

import React, { useState } from 'react';
import type { ChatMessage } from '../../lib/chatDB';
import type { AgentApprovalRequest } from '../../lib/agentRuntime';
import { ThinkingBlock } from '../agentic/ThinkingBlock';
import { ApprovalCard } from '../agentic/ApprovalCard';

interface AIAssistantMessageProps {
  message: ChatMessage;
  messageIndex: number;
  isStreaming: boolean;
  isCopied: boolean;
  isApplied: boolean;
  onCopy: () => void;
  onApply: () => void;
  onRetry: () => void;
  onResolveApproval: (approval: AgentApprovalRequest, status: 'accepted' | 'rejected') => Promise<void>;
  renderMarkdown: (content: string) => { __html: string };
}

export const AIAssistantMessage: React.FC<AIAssistantMessageProps> = ({
  message,
  messageIndex,
  isStreaming,
  isCopied,
  isApplied,
  onCopy,
  onApply,
  onRetry,
  onResolveApproval,
  renderMarkdown,
}) => {
  const markdownHtml = message.text ? renderMarkdown(message.text) : { __html: '' };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 16,
        paddingRight: 48,
      }}
    >
      {/* Reasoning Block - Above main content */}
      {message.reasoning && (
        <ThinkingBlock
          content={message.reasoning}
          isStreaming={isStreaming}
          defaultExpanded={false}
        />
      )}

      {/* Main Content - Markdown rendered */}
      <div
        className="ai-message-content"
        style={{
          fontSize: 14,
          lineHeight: 1.75,
          color: 'var(--c-fg)',
          wordBreak: 'break-word',
        }}
      >
        {isStreaming && !message.text ? (
          <StreamingPlaceholder />
        ) : (
          <div
            className="markdown-content ai-message-markdown"
            dangerouslySetInnerHTML={markdownHtml}
          />
        )}
      </div>

      {/* Approval Cards - Embedded below content */}
      {message.approvalRequests && message.approvalRequests.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {message.approvalRequests.map((approval) => (
            <ApprovalCard
              key={approval.id}
              approval={approval}
              onAccept={(a) => onResolveApproval(a, 'accepted')}
              onReject={(a) => onResolveApproval(a, 'rejected')}
            />
          ))}
        </div>
      )}

      {/* Tool Steps - Compact inline display */}
      {message.toolSteps && message.toolSteps.length > 0 && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            padding: '12px 14px',
            background: 'var(--c-elevated)',
            borderRadius: 10,
            border: '1px solid var(--c-border)',
          }}
        >
          <div
            style={{
              fontSize: 11,
              fontWeight: 600,
              color: 'var(--c-fg-muted)',
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
              marginBottom: 4,
            }}
          >
            任务执行
          </div>
          {message.toolSteps.map((step, idx) => (
            <div
              key={idx}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                fontSize: 12.5,
                color: 'var(--c-fg)',
              }}
            >
              <StatusIcon status={step.status} />
              <span style={{ flex: 1 }}>{step.summary}</span>
              {step.status === 'running' && (
                <span
                  style={{
                    fontSize: 10,
                    color: 'var(--c-fg-muted)',
                    animation: 'pulse 1.5s infinite',
                  }}
                >
                  执行中...
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Action Buttons - Only show when not streaming */}
      {!isStreaming && message.text && (
        <div
          style={{
            display: 'flex',
            gap: 8,
            paddingTop: 4,
          }}
        >
          <ActionButton
            icon={<CopyIcon />}
            label={isCopied ? '已复制' : '复制'}
            onClick={onCopy}
            active={isCopied}
          />
          <ActionButton
            icon={<ApplyIcon />}
            label={isApplied ? '已应用' : '应用'}
            onClick={onApply}
            active={isApplied}
          />
          <ActionButton
            icon={<RetryIcon />}
            label="重试"
            onClick={onRetry}
          />
        </div>
      )}

      {/* Streaming indicator */}
      {isStreaming && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            paddingTop: 4,
          }}
        >
          <div
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: 'var(--c-fg-muted)',
              animation: 'pulse 1.5s infinite',
            }}
          />
          <span style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>
            AI 正在思考...
          </span>
        </div>
      )}
    </div>
  );
};

// Streaming Placeholder
const StreamingPlaceholder: React.FC = () => (
  <div style={{ display: 'flex', gap: 6, padding: '4px 0' }}>
    {[0, 1, 2].map((i) => (
      <div
        key={i}
        style={{
          width: 8,
          height: 8,
          borderRadius: '50%',
          background: 'var(--c-fg-muted)',
          opacity: 0.4,
          animation: `typingDot 1.2s infinite ease-in-out`,
          animationDelay: `${i * 0.15}s`,
        }}
      />
    ))}
  </div>
);

// Action Button
const ActionButton: React.FC<{
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
}> = ({ icon, label, onClick, active }) => (
  <button
    onClick={onClick}
    style={{
      display: 'flex',
      alignItems: 'center',
      gap: 5,
      padding: '5px 10px',
      borderRadius: 6,
      border: '1px solid var(--c-border)',
      background: active ? 'var(--c-fg)' : 'transparent',
      color: active ? 'var(--c-surface)' : 'var(--c-fg-muted)',
      fontSize: 11.5,
      cursor: 'pointer',
      transition: 'all 0.15s',
    }}
    onMouseEnter={(e) => {
      if (!active) {
        (e.currentTarget as HTMLButtonElement).style.background = 'var(--c-elevated)';
        (e.currentTarget as HTMLButtonElement).style.color = 'var(--c-fg)';
      }
    }}
    onMouseLeave={(e) => {
      if (!active) {
        (e.currentTarget as HTMLButtonElement).style.background = 'transparent';
        (e.currentTarget as HTMLButtonElement).style.color = 'var(--c-fg-muted)';
      }
    }}
  >
    {icon}
    {label}
  </button>
);

// Status Icon for tool steps
const StatusIcon: React.FC<{ status: string }> = ({ status }) => {
  const iconStyle = { width: 14, height: 14, flexShrink: 0 };

  if (status === 'complete') {
    return (
      <svg style={iconStyle} viewBox="0 0 24 24" fill="none" stroke="var(--c-success)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="20 6 9 17 4 12"/>
      </svg>
    );
  }
  if (status === 'error') {
    return (
      <svg style={iconStyle} viewBox="0 0 24 24" fill="none" stroke="var(--c-danger)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <line x1="18" y1="6" x2="6" y2="18"/>
        <line x1="6" y1="6" x2="18" y2="18"/>
      </svg>
    );
  }
  if (status === 'waiting_approval') {
    return (
      <svg style={iconStyle} viewBox="0 0 24 24" fill="none" stroke="var(--c-link)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10"/>
        <line x1="12" y1="8" x2="12" y2="12"/>
        <line x1="12" y1="16" x2="12.01" y2="16"/>
      </svg>
    );
  }
  // running or pending
  return (
    <svg style={iconStyle} viewBox="0 0 24 24" fill="none" stroke="var(--c-fg-muted)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10"/>
      <polyline points="12 6 12 12 16 14"/>
    </svg>
  );
};

// Icons
const CopyIcon = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
  </svg>
);

const ApplyIcon = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12"/>
  </svg>
);

const RetryIcon = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="1 4 1 10 7 10"/>
    <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>
  </svg>
);
