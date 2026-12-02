import React, { useEffect, useState } from 'react';
import type { PlatformVariant } from '@/shared/adaptationTypes';
import { VariantStatusIndicator } from './VariantStatusBar';
import { allPlatformConfigs } from '@/platforms/configs';

interface PlatformVariantDetailProps {
  variant: PlatformVariant;
  hasDeepSeekKey: boolean;
  onRegenerate: () => void;
  onSkip: () => void;
  onUnskip: () => void;
  onLock: () => void;
  onUnlock: () => void;
  onEdit: (updates: Partial<PlatformVariant>) => void;
}

export const PlatformVariantDetail: React.FC<PlatformVariantDetailProps> = ({
  variant,
  hasDeepSeekKey,
  onRegenerate,
  onSkip,
  onUnskip,
  onLock,
  onUnlock,
  onEdit,
}) => {
  const platformConfig = allPlatformConfigs.find((c) => c.id === variant.platformId);
  const platformName = platformConfig?.name ?? variant.platformId;

  const isSkipped = variant.status === 'skipped';
  const isLocked = Boolean(variant.lockedAt);
  const canEdit = !isSkipped && !isLocked && variant.status !== 'generating';
  const canLock = canEdit && variant.status !== 'blocked';
  const canRegenerate = hasDeepSeekKey && !isSkipped && !isLocked && variant.status !== 'generating';
  const titleRequired = variant.issues.some((issue) => issue.code === 'title_missing');
  const [isEditing, setIsEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(variant.title ?? '');
  const [draftSummary, setDraftSummary] = useState(variant.summary ?? '');
  const [draftBody, setDraftBody] = useState(variant.body);
  const [draftTags, setDraftTags] = useState(variant.tags.join(', '));
  const [draftCta, setDraftCta] = useState(variant.cta ?? '');

  const applySurfaceHover = (button: HTMLButtonElement, background = 'var(--c-elevated)', borderColor = 'var(--c-fg-muted)', color = 'var(--c-fg)') => {
    button.style.background = background;
    button.style.borderColor = borderColor;
    button.style.color = color;
  };

  const resetSurfaceHover = (button: HTMLButtonElement, background = 'var(--c-surface)', borderColor = 'var(--c-border)', color = 'var(--c-fg)') => {
    button.style.background = background;
    button.style.borderColor = borderColor;
    button.style.color = color;
  };

  const applyPrimaryHover = (button: HTMLButtonElement) => {
    button.style.opacity = '0.92';
    button.style.transform = 'translateY(-1px)';
  };

  const resetPrimaryHover = (button: HTMLButtonElement) => {
    button.style.opacity = '1';
    button.style.transform = 'translateY(0)';
  };

  useEffect(() => {
    setIsEditing(false);
    setDraftTitle(variant.title ?? '');
    setDraftSummary(variant.summary ?? '');
    setDraftBody(variant.body);
    setDraftTags(variant.tags.join(', '));
    setDraftCta(variant.cta ?? '');
  }, [variant]);

  const handleSaveEdit = () => {
    const nextTags = draftTags
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);

    onEdit({
      title: draftTitle.trim() || undefined,
      summary: draftSummary.trim() || undefined,
      body: draftBody,
      tags: nextTags,
      cta: draftCta.trim() || undefined,
    });
    setIsEditing(false);
  };

  return (
    <div style={{
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      background: 'var(--c-panel)',
      borderLeft: '1px solid var(--c-border)',
    }}>
      {/* Header */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'flex-start',
        padding: '16px 20px',
        borderBottom: '1px solid var(--c-border)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ fontSize: 16, fontWeight: 600, color: 'var(--c-fg)' }}>
            {platformName}
          </span>
          <VariantStatusIndicator status={variant.status} />
        </div>
      </div>

      {/* Content */}
      <div style={{ flex: 1, overflow: 'auto', padding: 20 }}>
        {/* 标题 */}
        {(variant.title || isEditing || titleRequired) && (
          <div style={{ marginBottom: 20 }}>
            <label style={{ fontSize: 12, color: 'var(--c-fg-muted)', display: 'block', marginBottom: 6 }}>
              标题
            </label>
            {isEditing ? (
              <input
                value={draftTitle}
                onChange={(event) => setDraftTitle(event.target.value)}
                style={{
                  width: '100%',
                  fontSize: 14,
                  color: 'var(--c-fg)',
                  background: 'var(--c-canvas)',
                  border: '1px solid var(--c-border)',
                  borderRadius: 8,
                  padding: '10px 12px',
                }}
              />
            ) : (
              <div style={{
                fontSize: 15,
                fontWeight: 500,
                color: 'var(--c-fg)',
                lineHeight: 1.5,
              }}>
                {variant.title}
              </div>
            )}
          </div>
        )}

        {/* 摘要 */}
        {variant.summary && (
          <div style={{ marginBottom: 20 }}>
            <label style={{ fontSize: 12, color: 'var(--c-fg-muted)', display: 'block', marginBottom: 6 }}>
              摘要
            </label>
            {isEditing ? (
              <textarea
                value={draftSummary}
                onChange={(event) => setDraftSummary(event.target.value)}
                rows={3}
                style={{
                  width: '100%',
                  fontSize: 13,
                  color: 'var(--c-fg)',
                  background: 'var(--c-canvas)',
                  border: '1px solid var(--c-border)',
                  borderRadius: 8,
                  padding: '10px 12px',
                  resize: 'vertical',
                }}
              />
            ) : (
              <div style={{ fontSize: 13, color: 'var(--c-fg)', lineHeight: 1.6 }}>
                {variant.summary}
              </div>
            )}
          </div>
        )}

        {/* 正文 */}
        <div style={{ marginBottom: 20 }}>
          <label style={{ fontSize: 12, color: 'var(--c-fg-muted)', display: 'block', marginBottom: 6 }}>
            正文 ({variant.body.length} 字)
          </label>
          {isEditing ? (
            <textarea
              value={draftBody}
              onChange={(event) => setDraftBody(event.target.value)}
              rows={12}
              style={{
                width: '100%',
                fontSize: 13,
                color: 'var(--c-fg)',
                lineHeight: 1.7,
                padding: 12,
                background: 'var(--c-canvas)',
                borderRadius: 8,
                border: '1px solid var(--c-border)',
                resize: 'vertical',
              }}
            />
          ) : (
            <div style={{
              fontSize: 13,
              color: 'var(--c-fg)',
              lineHeight: 1.7,
              whiteSpace: 'pre-wrap',
              maxHeight: 300,
              overflow: 'auto',
              padding: 12,
              background: 'var(--c-elevated)',
              borderRadius: 8,
            }}>
              {variant.body}
            </div>
          )}
        </div>

        {/* 标签 */}
        {(variant.tags.length > 0 || isEditing) && (
          <div style={{ marginBottom: 20 }}>
            <label style={{ fontSize: 12, color: 'var(--c-fg-muted)', display: 'block', marginBottom: 6 }}>
              标签
            </label>
            {isEditing ? (
              <input
                value={draftTags}
                onChange={(event) => setDraftTags(event.target.value)}
                placeholder="用逗号分隔标签"
                style={{
                  width: '100%',
                  fontSize: 13,
                  color: 'var(--c-fg)',
                  background: 'var(--c-canvas)',
                  border: '1px solid var(--c-border)',
                  borderRadius: 8,
                  padding: '10px 12px',
                }}
              />
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {variant.tags.map((tag, i) => (
                  <span
                    key={i}
                    style={{
                      fontSize: 12,
                      color: 'var(--c-fg)',
                      background: 'var(--c-elevated)',
                      padding: '4px 10px',
                      borderRadius: 20,
                    }}
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* CTA */}
        {(variant.cta || isEditing) && (
          <div style={{ marginBottom: 20 }}>
            <label style={{ fontSize: 12, color: 'var(--c-fg-muted)', display: 'block', marginBottom: 6 }}>
              行动号召 (CTA)
            </label>
            {isEditing ? (
              <input
                value={draftCta}
                onChange={(event) => setDraftCta(event.target.value)}
                style={{
                  width: '100%',
                  fontSize: 13,
                  color: 'var(--c-fg)',
                  background: 'var(--c-canvas)',
                  border: '1px solid var(--c-border)',
                  borderRadius: 8,
                  padding: '10px 12px',
                }}
              />
            ) : (
              <div style={{
                fontSize: 13,
                color: 'var(--c-fg)',
                fontStyle: 'italic',
              }}>
                {variant.cta}
              </div>
            )}
          </div>
        )}

        {/* 问题列表 */}
        {variant.issues.length > 0 && (
          <div style={{ marginBottom: 20 }}>
            <label style={{ fontSize: 12, color: 'var(--c-fg-muted)', display: 'block', marginBottom: 8 }}>
              问题 ({variant.issues.length})
            </label>
            {variant.issues.map((issue, i) => (
              <div
                key={i}
                style={{
                  padding: '8px 12px',
                  marginBottom: 6,
                  background: issue.level === 'blocked' ? '#fee2e2' : '#fef3c7',
                  borderRadius: 6,
                  fontSize: 12,
                  color: issue.level === 'blocked' ? '#dc2626' : '#d97706',
                }}
              >
                <strong>{issue.level === 'blocked' ? '[阻塞] ' : '[警告] '}</strong>
                {issue.message}
              </div>
            ))}
          </div>
        )}

        {/* 元信息 */}
        <div style={{ fontSize: 11, color: 'var(--c-fg-subtle)' }}>
          <p style={{ margin: '4px 0' }}>版本来源: {variant.generatedFrom}</p>
          <p style={{ margin: '4px 0' }}>更新时间: {new Date(variant.updatedAt).toLocaleString()}</p>
          {variant.editedAt && (
            <p style={{ margin: '4px 0' }}>编辑时间: {new Date(variant.editedAt).toLocaleString()}</p>
          )}
          {variant.lockedAt && (
            <p style={{ margin: '4px 0' }}>锁定时间: {new Date(variant.lockedAt).toLocaleString()}</p>
          )}
        </div>
      </div>

      {/* Actions */}
      <div style={{
        padding: 16,
        borderTop: '1px solid var(--c-border)',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            onClick={onRegenerate}
            disabled={!canRegenerate}
            title="将当前草稿标题和正文发送给 DeepSeek，生成此平台的版本。"
            style={{
              flex: 1,
              padding: '10px 0',
              borderRadius: 8,
              fontSize: 13,
              border: '1px solid var(--c-border)',
              background: 'var(--c-surface)',
              color: 'var(--c-fg)',
              cursor: !canRegenerate ? 'not-allowed' : 'pointer',
              opacity: !canRegenerate ? 0.5 : 1,
              transition: 'background .12s, border-color .12s, color .12s',
            }}
            onMouseEnter={(event) => {
              if (!canRegenerate) return;
              applySurfaceHover(event.currentTarget);
            }}
            onMouseLeave={(event) => resetSurfaceHover(event.currentTarget)}
          >
            用 DeepSeek 重新生成
          </button>

          {isSkipped ? (
            <button
              onClick={onUnskip}
              title="恢复这个平台参与本次分发。"
              style={{
                flex: 1,
                padding: '10px 0',
                borderRadius: 8,
                fontSize: 13,
                border: '1px solid var(--c-border)',
                background: 'var(--c-surface)',
                color: 'var(--c-fg)',
                cursor: 'pointer',
                transition: 'background .12s, border-color .12s, color .12s',
              }}
              onMouseEnter={(event) => applySurfaceHover(event.currentTarget)}
              onMouseLeave={(event) => resetSurfaceHover(event.currentTarget)}
            >
              取消跳过
            </button>
          ) : (
            <button
              onClick={onSkip}
              title="本次分发跳过这个平台，不会把它加入最终发布队列。"
              style={{
                flex: 1,
                padding: '10px 0',
                borderRadius: 8,
                fontSize: 13,
                border: '1px solid var(--c-border)',
                background: 'var(--c-surface)',
                color: 'var(--c-fg-muted)',
                cursor: 'pointer',
                transition: 'background .12s, border-color .12s, color .12s',
              }}
              onMouseEnter={(event) => applySurfaceHover(event.currentTarget, 'var(--c-elevated)', 'var(--c-fg-muted)', 'var(--c-fg)')}
              onMouseLeave={(event) => resetSurfaceHover(event.currentTarget, 'var(--c-surface)', 'var(--c-border)', 'var(--c-fg-muted)')}
            >
              跳过此平台
            </button>
          )}
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          {isLocked ? (
            <button
              onClick={onUnlock}
              title="取消锁定。之后母稿变化时，这个平台版本可以被自动重新生成。"
              style={{
                flex: 1,
                padding: '10px 0',
                borderRadius: 8,
                fontSize: 13,
                border: '1px solid #8b5cf6',
                background: '#ede9fe',
                color: '#8b5cf6',
                cursor: 'pointer',
                transition: 'opacity .12s, transform .12s',
              }}
              onMouseEnter={(event) => applyPrimaryHover(event.currentTarget)}
              onMouseLeave={(event) => resetPrimaryHover(event.currentTarget)}
            >
              解锁版本
            </button>
          ) : (
            <button
              onClick={onLock}
              disabled={!canLock}
              title={isSkipped ? '当前平台已跳过，不能锁定版本。' : '锁定当前平台版本。后续母稿变化时，不自动覆盖这一版。'}
              style={{
                flex: 1,
                padding: '10px 0',
                borderRadius: 8,
                fontSize: 13,
                border: '1px solid var(--c-border)',
                background: 'var(--c-surface)',
                color: 'var(--c-fg)',
                cursor: !canLock ? 'not-allowed' : 'pointer',
                opacity: !canLock ? 0.5 : 1,
                transition: 'background .12s, border-color .12s, color .12s',
              }}
              onMouseEnter={(event) => {
                if (!canLock) return;
                applySurfaceHover(event.currentTarget);
              }}
              onMouseLeave={(event) => resetSurfaceHover(event.currentTarget)}
            >
              锁定版本
            </button>
          )}

          {isEditing ? (
            <button
              onClick={handleSaveEdit}
              disabled={!canEdit}
              style={{
                flex: 1,
                padding: '10px 0',
                borderRadius: 8,
                fontSize: 13,
                border: 'none',
                background: 'var(--c-fg)',
                color: 'var(--c-surface)',
                cursor: !canEdit ? 'not-allowed' : 'pointer',
                opacity: !canEdit ? 0.5 : 1,
                transition: 'opacity .12s, transform .12s',
              }}
              onMouseEnter={(event) => {
                if (!canEdit) return;
                applyPrimaryHover(event.currentTarget);
              }}
              onMouseLeave={(event) => resetPrimaryHover(event.currentTarget)}
            >
              保存修改
            </button>
          ) : (
            <button
              onClick={() => setIsEditing(true)}
              disabled={!canEdit}
              title={isSkipped ? '当前平台已跳过，不能编辑版本。' : '手动修改这个平台的标题、正文、标签或 CTA。'}
              style={{
                flex: 1,
                padding: '10px 0',
                borderRadius: 8,
                fontSize: 13,
                border: 'none',
                background: 'var(--c-fg)',
                color: 'var(--c-surface)',
                cursor: !canEdit ? 'not-allowed' : 'pointer',
                opacity: !canEdit ? 0.5 : 1,
                transition: 'opacity .12s, transform .12s',
              }}
              onMouseEnter={(event) => {
                if (!canEdit) return;
                applyPrimaryHover(event.currentTarget);
              }}
              onMouseLeave={(event) => resetPrimaryHover(event.currentTarget)}
            >
              编辑此版本
            </button>
          )}
        </div>

        {isEditing && (
          <button
            onClick={() => {
              setIsEditing(false);
              setDraftTitle(variant.title ?? '');
              setDraftSummary(variant.summary ?? '');
              setDraftBody(variant.body);
              setDraftTags(variant.tags.join(', '));
              setDraftCta(variant.cta ?? '');
            }}
            title="放弃这次手动修改，恢复到当前已保存的平台版本。"
            style={{
              width: '100%',
              padding: '10px 0',
              borderRadius: 8,
              fontSize: 13,
              border: '1px solid var(--c-border)',
              background: 'var(--c-surface)',
              color: 'var(--c-fg-muted)',
              cursor: 'pointer',
              transition: 'background .12s, border-color .12s, color .12s',
            }}
            onMouseEnter={(event) => applySurfaceHover(event.currentTarget, 'var(--c-elevated)', 'var(--c-fg-muted)', 'var(--c-fg)')}
            onMouseLeave={(event) => resetSurfaceHover(event.currentTarget, 'var(--c-surface)', 'var(--c-border)', 'var(--c-fg-muted)')}
          >
            取消编辑
          </button>
        )}
      </div>
    </div>
  );
};
