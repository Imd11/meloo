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
import { useI18n } from '../../i18n';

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
  thinkingStartTime?: number;  // 思考开始的 Unix ms 时间戳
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
  thinkingStartTime,
}) => {
  const { t } = useI18n();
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
          isStreaming={message.isThinking === true}
          startTime={thinkingStartTime}
          duration={message.thinkingDuration}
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
            {t('ai.toolExecution')}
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
                  {t('ai.toolRunning')}
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Action Buttons + Cost Footer - Only show when not streaming */}
      {!isStreaming && message.text && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            paddingTop: 4,
          }}
        >
          <div style={{ display: 'flex', gap: 8 }}>
            <ActionButton
              icon={<CopyIcon />}
              label={isCopied ? t('ai.copied') : t('ai.copy')}
              onClick={onCopy}
              active={isCopied}
            />
            <ActionButton
              icon={<RetryIcon />}
              label={t('ai.retry')}
              onClick={onRetry}
            />
          </div>

          {/* Token 用量显示 - 右下角 */}
          {message.usage && (
            <CostFooter tokens={message.usage.total_tokens} label={t('ai.tokens')} />
          )}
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

// Action Button - 对齐 DeepTutor RoughActionButton 风格
const ActionButton: React.FC<{
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
}> = ({ icon, label, onClick, active }) => (
  <button
    onClick={onClick}
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 4,
      padding: '3px 6px',
      borderRadius: 4,
      border: 'none',
      background: 'transparent',
      color: active ? 'var(--c-fg)' : 'var(--c-fg-muted)',
      fontSize: 11,
      cursor: 'pointer',
      transition: 'color 0.15s',
    }}
    onMouseEnter={(e) => {
      if (!active) {
        (e.currentTarget as HTMLButtonElement).style.color = 'var(--c-fg)';
      }
    }}
    onMouseLeave={(e) => {
      if (!active) {
        (e.currentTarget as HTMLButtonElement).style.color = 'var(--c-fg-muted)';
      }
    }}
  >
    {icon}
    <span>{label}</span>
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

// Cost Footer - Token 用量显示
const CostFooter: React.FC<{
  tokens: number;
  label: string;
}> = ({ tokens, label }) => {
  const formatTokens = (n: number) => {
    if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
    return String(n);
  };

  return (
    <div
      style={{
        marginLeft: 'auto',
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        fontSize: 10,
        color: 'var(--c-fg-muted)',
        opacity: 0.5,
      }}
    >
      <CoinsIcon size={10} strokeWidth={1.5} style={{ flexShrink: 0 }} />
      <span>{formatTokens(tokens)} {label}</span>
    </div>
  );
};

// Icons
const CoinsIcon = ({ size = 11, strokeWidth = 2, style = {} }: { size?: number; strokeWidth?: number; style?: React.CSSProperties }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    style={style}
  >
    <circle cx="8" cy="8" r="6"/>
    <path d="M18.09 10.37A6 6 0 1 1 10.34 18"/>
    <path d="M7 6h1v4"/>
    <path d="m16.71 13.88.7.71-2.82 2.82"/>
  </svg>
);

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
