import React, { useEffect, useState, useMemo } from 'react';
import type { PlatformVariant, PlatformVariantStatus, PlatformPublishPayload } from '@/shared/adaptationTypes';
import type { ContentType } from '@/shared/types';
import { allPlatformConfigs } from '@/platforms/configs';
import { PlatformVariantTile } from './PlatformVariantTile';
import { PlatformVariantDetail } from './PlatformVariantDetail';

interface DistributionGalleryProps {
  isOpen: boolean;
  hasDeepSeekKey: boolean;
  onGenerateWithAI: () => void;
  onClose: () => void;
  variants: Map<string, PlatformVariant>;
  selectedPlatformIds: readonly string[];
  contentType: ContentType;
  autoPublish: boolean;
  audioDataUrl?: string;
  onConfirm: (payloads: PlatformPublishPayload[]) => void;
  onRegenerateVariant: (platformId: string) => void;
  onSkipVariant: (platformId: string) => void;
  onUnskipVariant: (platformId: string) => void;
  onLockVariant: (platformId: string) => void;
  onUnlockVariant: (platformId: string) => void;
  onUpdateVariant: (platformId: string, updates: Partial<PlatformVariant>) => void;
}

const STATUS_PRIORITY: PlatformVariantStatus[] = [
  'blocked', 'warning', 'edited', 'ready', 'stale', 'generating', 'idle', 'locked', 'skipped',
];

export const DistributionGallery: React.FC<DistributionGalleryProps> = ({
  isOpen,
  hasDeepSeekKey,
  onGenerateWithAI,
  onClose,
  variants,
  selectedPlatformIds,
  contentType,
  autoPublish,
  audioDataUrl,
  onConfirm,
  onRegenerateVariant,
  onSkipVariant,
  onUnskipVariant,
  onLockVariant,
  onUnlockVariant,
  onUpdateVariant,
}) => {
  const [selectedPlatformId, setSelectedPlatformId] = useState<string | null>(null);
  const selectedSet = useMemo(() => new Set(selectedPlatformIds), [selectedPlatformIds]);

  const applySurfaceHover = (button: HTMLButtonElement) => {
    button.style.background = 'var(--c-surface)';
    button.style.borderColor = 'var(--c-fg-muted)';
    button.style.color = 'var(--c-fg)';
  };

  const resetSurfaceHover = (button: HTMLButtonElement) => {
    button.style.background = 'var(--c-elevated)';
    button.style.borderColor = 'var(--c-border)';
    button.style.color = 'var(--c-fg-muted)';
  };

  const applyPrimaryHover = (button: HTMLButtonElement) => {
    button.style.opacity = '0.92';
    button.style.transform = 'translateY(-1px)';
  };

  const resetPrimaryHover = (button: HTMLButtonElement) => {
    button.style.opacity = '1';
    button.style.transform = 'translateY(0)';
  };

  // 按优先级排序平台
  const sortedPlatformIds = useMemo(() => {
    const ids = Array.from(selectedSet);
    return ids.sort((a, b) => {
      const statusA = variants.get(a)?.status ?? 'idle';
      const statusB = variants.get(b)?.status ?? 'idle';
      const priorityA = STATUS_PRIORITY.indexOf(statusA);
      const priorityB = STATUS_PRIORITY.indexOf(statusB);
      if (priorityA !== priorityB) return priorityA - priorityB;
      return a.localeCompare(b);
    });
  }, [selectedSet, variants]);

  // 自动聚焦第一个 blocked/warning
  React.useEffect(() => {
    if (!isOpen || selectedPlatformId) return;
    const firstFocusId = sortedPlatformIds.find((id) => {
      const status = variants.get(id)?.status;
      return status === 'blocked' || status === 'warning';
    }) ?? sortedPlatformIds[0];
    if (firstFocusId) setSelectedPlatformId(firstFocusId);
  }, [isOpen, sortedPlatformIds, variants, selectedPlatformId]);

  React.useEffect(() => {
    if (!selectedPlatformId) return;
    if (sortedPlatformIds.includes(selectedPlatformId)) return;
    setSelectedPlatformId(sortedPlatformIds[0] ?? null);
  }, [selectedPlatformId, sortedPlatformIds]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      onClose();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // 计算统计
  const stats = useMemo(() => {
    const counts = { total: selectedPlatformIds.length, ready: 0, warning: 0, blocked: 0, skipped: 0, pending: 0 };
    for (const platformId of selectedPlatformIds) {
      const variant = variants.get(platformId);
      if (!variant || variant.status === 'generating') {
        counts.pending++;
        continue;
      }
      if (variant.status === 'ready' || variant.status === 'edited' || variant.status === 'locked') counts.ready++;
      if (variant.status === 'warning') counts.warning++;
      if (variant.status === 'blocked' || variant.status === 'stale') counts.blocked++;
      if (variant.status === 'skipped') counts.skipped++;
    }
    return counts;
  }, [selectedPlatformIds, variants]);

  // 检查是否可以直接分发
  const canConfirm = stats.blocked === 0 &&
    stats.pending === 0 && stats.total > stats.skipped;
  const canGenerate = hasDeepSeekKey && Array.from(variants.values()).some(variant =>
    !variant.lockedAt && variant.status !== 'skipped' && variant.status !== 'generating');

  // 构建 payloads 并确认分发
  const handleConfirm = () => {
    if (!canConfirm) return;
    const payloads: PlatformPublishPayload[] = [];
    for (const platformId of selectedPlatformIds) {
      const variant = variants.get(platformId);
      if (!variant) continue;
      if (variant.status === 'skipped') continue;
      const platform = allPlatformConfigs.find(config => config.id === platformId);
      if (!platform?.contentTypes.length) return;
      payloads.push({
        platformId,
        contentType: platform.contentTypes.includes(contentType) ? contentType : platform.contentTypes[0],
        title: variant.title,
        summary: variant.summary,
        body: variant.body,
        tags: variant.tags,
        cta: variant.cta,
        coverImageDataUrl: variant.coverImageDataUrl,
        imageDataUrls: variant.imageDataUrls,
        audioDataUrl,
        autoPublish,
        target: variant.target,
      });
    }
    onConfirm(payloads);
  };

  if (!isOpen) return null;

  const selectedVariant = selectedPlatformId ? variants.get(selectedPlatformId) : null;
  const selectedPendingPlatformId = selectedPlatformId && !selectedVariant ? selectedPlatformId : null;

  return (
    <div
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return;
        onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        display: 'flex',
        alignItems: 'stretch',
        background: 'rgba(0, 0, 0, 0.5)',
      }}
    >
      {/* 主内容区 */}
      <div
        onMouseDown={(event) => event.stopPropagation()}
        style={{
          flex: 1,
          margin: 'auto',
          maxWidth: 1200,
          maxHeight: '90vh',
          background: 'var(--c-canvas)',
          borderRadius: 16,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
        }}
      >
        {/* Header */}
        <div style={{
          padding: '20px 24px',
          borderBottom: '1px solid var(--c-border)',
          flexShrink: 0,
        }}>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: 'var(--c-fg)' }}>
            确认分发
          </h2>
          <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--c-fg-muted)' }}>
            默认在本机生成平台版本。使用 DeepSeek 时，草稿标题和正文会发送给 DeepSeek。
            {!hasDeepSeekKey && ' 如需使用，请先在设置中填写自己的 DeepSeek API Key。'}
          </p>

          <button
            type="button"
            onClick={onGenerateWithAI}
            disabled={!canGenerate}
            style={{ marginTop: 10, padding: '6px 12px' }}
          >
            用 DeepSeek 生成所选平台版本
          </button>

          {/* 统计栏 */}
          <div style={{
            display: 'flex',
            gap: 16,
            marginTop: 16,
            padding: '12px 16px',
            background: 'var(--c-panel)',
            border: '1px solid var(--c-border)',
            borderRadius: 10,
            fontSize: 13,
          }}>
            <span style={{ color: 'var(--c-fg)' }}>
              已选平台: <strong>{stats.total}</strong>
            </span>
            <span style={{ color: '#10b981' }}>
              已就绪: <strong>{stats.ready}</strong>
            </span>
            {stats.warning > 0 && (
              <span style={{ color: '#f59e0b' }}>
                有风险: <strong>{stats.warning}</strong>
              </span>
            )}
            {stats.pending > 0 && (
              <span style={{ color: 'var(--c-fg-muted)' }}>
                准备中: <strong>{stats.pending}</strong>
              </span>
            )}
            {stats.blocked > 0 && (
              <span style={{ color: '#ef4444' }}>
                阻塞: <strong>{stats.blocked}</strong>
              </span>
            )}
            {stats.skipped > 0 && (
              <span style={{ color: 'var(--c-fg-muted)' }}>
                跳过: <strong>{stats.skipped}</strong>
              </span>
            )}
          </div>
        </div>

        {/* Body */}
        <div style={{
          flex: 1,
          display: 'flex',
          overflow: 'hidden',
          background: 'var(--c-canvas)',
        }}>
          {/* Gallery Grid */}
          <div style={{
            flex: 1,
            overflow: 'auto',
            padding: 20,
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
            gap: 16,
            alignContent: 'start',
          }}>
            {sortedPlatformIds.map((platformId) => {
              const variant = variants.get(platformId);
              return (
                <PlatformVariantTile
                  key={platformId}
                  platformId={platformId}
                  variant={variant}
                  isPending={!variant}
                  isSelected={platformId === selectedPlatformId}
                  onClick={() => setSelectedPlatformId(platformId)}
                />
              );
            })}
          </div>

          {/* Detail Panel */}
          {selectedVariant && selectedPlatformId && (
            <div style={{ width: 400, flexShrink: 0 }}>
              <PlatformVariantDetail
                variant={selectedVariant}
                hasDeepSeekKey={hasDeepSeekKey}
                onRegenerate={() => onRegenerateVariant(selectedPlatformId)}
                onSkip={() => onSkipVariant(selectedPlatformId)}
                onUnskip={() => onUnskipVariant(selectedPlatformId)}
                onLock={() => onLockVariant(selectedPlatformId)}
                onUnlock={() => onUnlockVariant(selectedPlatformId)}
                onEdit={(updates) => onUpdateVariant(selectedPlatformId, updates)}
              />
            </div>
          )}
          {selectedPendingPlatformId && (
            <div style={{
              width: 400,
              flexShrink: 0,
              borderLeft: '1px solid var(--c-border)',
              background: 'var(--c-panel)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 24,
            }}>
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--c-fg)', marginBottom: 8 }}>
                  正在准备平台版本
                </div>
                <div style={{ fontSize: 12, color: 'var(--c-fg-muted)', lineHeight: 1.6 }}>
                  这个平台的内容还在生成。你可以先停留在这里，生成完成后会自动显示最终版本。
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div style={{
          padding: '16px 24px',
          borderTop: '1px solid var(--c-border)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexShrink: 0,
          background: 'var(--c-canvas)',
        }}>
          <div>
            <button
              onClick={onClose}
            style={{
              padding: '10px 20px',
              borderRadius: 8,
              fontSize: 13,
              border: '1px solid var(--c-border)',
              background: 'var(--c-elevated)',
              color: 'var(--c-fg-muted)',
              cursor: 'pointer',
              transition: 'background .12s, border-color .12s, color .12s',
            }}
            onMouseEnter={(event) => applySurfaceHover(event.currentTarget)}
            onMouseLeave={(event) => resetSurfaceHover(event.currentTarget)}
          >
            返回编辑
          </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            {stats.blocked > 0 && (
              <span style={{ fontSize: 12, color: '#ef4444' }}>
                存在阻塞问题，无法分发
              </span>
            )}
            {stats.pending > 0 && (
              <span style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>
                还有平台版本正在准备
              </span>
            )}
            <button
              onClick={handleConfirm}
              disabled={!canConfirm}
              style={{
                padding: '12px 32px',
                borderRadius: 8,
                fontSize: 14,
                fontWeight: 600,
                border: 'none',
                background: canConfirm ? 'var(--c-fg)' : 'var(--c-elevated)',
                color: canConfirm ? 'var(--c-surface)' : 'var(--c-fg-subtle)',
                cursor: canConfirm ? 'pointer' : 'not-allowed',
                transition: 'opacity .12s, transform .12s',
              }}
              onMouseEnter={(event) => {
                if (!canConfirm) return;
                applyPrimaryHover(event.currentTarget);
              }}
              onMouseLeave={(event) => resetPrimaryHover(event.currentTarget)}
            >
              确认分发
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
