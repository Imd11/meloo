import React from 'react';
import type { PlatformVariant } from '@/shared/adaptationTypes';
import { VariantStatusIndicator } from './VariantStatusBar';
import { allPlatformConfigs } from '@/platforms/configs';

interface PlatformVariantTileProps {
  platformId: string;
  variant?: PlatformVariant;
  isPending?: boolean;
  isSelected: boolean;
  onClick: () => void;
}

export const PlatformVariantTile: React.FC<PlatformVariantTileProps> = ({
  platformId,
  variant,
  isPending = false,
  isSelected,
  onClick,
}) => {
  const platformConfig = allPlatformConfigs.find((c) => c.id === platformId);
  const platformName = platformConfig?.name ?? platformId;
  const platformIcon = platformConfig?.icon ?? '';

  // 正文预览（前 120-240 字）
  const bodyPreview = variant ? variant.body.slice(0, 180) + (variant.body.length > 180 ? '...' : '') : '正在为这个平台准备专属版本...';

  // 字数统计
  const wordCount = variant?.body.length ?? 0;
  const limit = platformConfig?.limits.textLength;
  const wordCountDisplay = isPending ? '准备中' : limit ? `${wordCount}/${limit}` : `${wordCount} 字`;

  return (
    <div
      onClick={onClick}
      style={{
        padding: 14,
        background: isSelected
          ? 'color-mix(in srgb, var(--c-panel) 72%, var(--c-surface))'
          : 'var(--c-panel)',
        border: `1.5px solid ${isSelected ? 'var(--c-fg)' : 'var(--c-border)'}`,
        borderRadius: 10,
        cursor: 'pointer',
        boxShadow: isSelected
          ? '0 8px 18px color-mix(in srgb, var(--c-shadow-sm) 20%, transparent)'
          : 'none',
        transition: 'border-color .15s, background .15s, box-shadow .15s',
        opacity: variant?.status === 'skipped' ? 0.6 : 1,
      }}
    >
      {/* 头部：平台信息 + 状态 */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {platformIcon && (
            <img
              src={chrome.runtime.getURL(`assets/logos/${platformIcon}`)}
              alt={platformName}
              style={{ width: 20, height: 20, objectFit: 'contain' }}
              onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
            />
          )}
          <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--c-fg)' }}>
            {platformName}
          </span>
        </div>
        <VariantStatusIndicator status={isPending ? 'generating' : variant?.status ?? 'idle'} />
      </div>

      {/* 原型标签 */}
      <div style={{ marginBottom: 8 }}>
        <span style={{
          fontSize: 10,
          color: 'var(--c-fg-muted)',
          background: 'var(--c-elevated)',
          padding: '2px 6px',
          borderRadius: 4,
        }}>
          {isPending ? '正在生成' : variant?.generatedFrom === 'rules' ? '规则生成' : variant?.generatedFrom === 'llm' ? 'LLM 生成' : '混合生成'}
        </span>
      </div>

      {/* 标题预览 */}
      {variant?.title && (
        <div style={{ marginBottom: 6 }}>
          <span style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>标题: </span>
          <span style={{ fontSize: 12, color: 'var(--c-fg)' }}>
            {variant.title.length > 40 ? variant.title.slice(0, 40) + '...' : variant.title}
          </span>
        </div>
      )}

      {/* 正文预览 */}
      <div style={{ marginBottom: 8 }}>
        <p style={{
          fontSize: 12,
          color: 'var(--c-fg-muted)',
          margin: 0,
          lineHeight: 1.5,
          overflow: 'hidden',
          display: '-webkit-box',
          WebkitLineClamp: 3,
          WebkitBoxOrient: 'vertical',
        }}>
          {bodyPreview}
        </p>
      </div>

      {/* 标签预览 */}
      {variant && variant.tags.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8 }}>
          {variant.tags.slice(0, 3).map((tag, i) => (
            <span
              key={i}
              style={{
                fontSize: 10,
                color: 'var(--c-fg-muted)',
                background: 'var(--c-elevated)',
                padding: '2px 6px',
                borderRadius: 4,
              }}
            >
              {tag}
            </span>
          ))}
          {variant.tags.length > 3 && (
            <span style={{ fontSize: 10, color: 'var(--c-fg-muted)' }}>
              +{variant.tags.length - 3}
            </span>
          )}
        </div>
      )}

      {/* 底部统计 */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        fontSize: 11,
        color: 'var(--c-fg-subtle)',
        borderTop: '1px solid var(--c-border)',
        paddingTop: 8,
        marginTop: 4,
      }}>
        <span>字数: {wordCountDisplay}</span>
        <span>
          封面: {variant?.coverImageDataUrl ? '有' : '无'}
        </span>
      </div>

      {/* 问题提示 */}
      {variant && variant.issues.length > 0 && (
        <div style={{ marginTop: 8 }}>
          {variant.issues.slice(0, 2).map((issue, i) => (
            <div
              key={i}
              style={{
                fontSize: 11,
                color: issue.level === 'blocked' ? '#ef4444' : '#f59e0b',
                marginTop: 2,
              }}
            >
              {issue.message}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
