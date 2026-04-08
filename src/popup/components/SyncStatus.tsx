import React from 'react';
import type { PlatformSyncStatus } from '@/shared/types';
import { allPlatformConfigs } from '@/platforms/configs';
import { useI18n } from '../i18n';

interface SyncStatusProps {
  statuses: Map<string, PlatformSyncStatus>;
}

const STATE_COLORS: Record<PlatformSyncStatus['state'], string> = {
  pending:    'var(--c-fg-subtle)',
  checking:   'var(--c-link)',
  publishing: 'var(--c-link)',
  success:    'var(--c-accent-fg)',
  failed:     'var(--c-danger)',
  skipped:    'var(--c-warning)',
};

export const SyncStatus: React.FC<SyncStatusProps> = ({ statuses }) => {
  const { t } = useI18n();
  const entries = Array.from(statuses.entries());
  const total = entries.length;
  const done = entries.filter(([, s]) =>
    s.state === 'success' || s.state === 'failed' || s.state === 'skipped'
  ).length;
  const pct = total > 0 ? (done / total) * 100 : 0;
  const stateLabels: Record<PlatformSyncStatus['state'], string> = {
    pending: t('sync.pending'),
    checking: t('sync.checking'),
    publishing: t('sync.publishing'),
    success: t('sync.success'),
    failed: t('sync.failed'),
    skipped: t('sync.skipped'),
  };

  return (
    <div style={{
      background: 'var(--c-surface)', border: '1px solid var(--c-border)',
      borderRadius: 12, padding: 16, display: 'flex', flexDirection: 'column', gap: 10,
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--c-fg-muted)' }}>{t('sync.progress')}</span>
        <span style={{ fontSize: 12, color: 'var(--c-fg)', fontVariantNumeric: 'tabular-nums' }}>
          {done}/{total}
        </span>
      </div>

      <div style={{
        width: '100%', height: 4, borderRadius: 2,
        background: 'var(--c-elevated)', overflow: 'hidden',
      }}>
        <div style={{
          height: '100%', borderRadius: 2,
          background: 'linear-gradient(90deg, var(--c-accent), var(--c-accent-fg))',
          width: `${pct}%`, transition: 'width .5s ease',
        }} />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 160, overflowY: 'auto' }}>
        {entries.map(([platformId, status]) => {
          const name = allPlatformConfigs.find((c) => c.id === platformId)?.name ?? platformId;
          const color = STATE_COLORS[status.state];
          const isActive = status.state === 'checking' || status.state === 'publishing';
          return (
            <div key={platformId} style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12,
            }}>
              <span style={{ color: 'var(--c-fg-muted)' }}>{name}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {isActive && (
                  <span style={{
                    width: 5, height: 5, borderRadius: '50%',
                    background: color, animation: 'pulse 1s infinite',
                  }} />
                )}
                <span style={{ color }}>
                  {stateLabels[status.state]}
                  {status.state === 'failed' && 'error' in status && (
                    <span style={{ marginLeft: 4, color: 'var(--c-fg-subtle)' }}>({status.error})</span>
                  )}
                  {status.state === 'skipped' && 'reason' in status && (
                    <span style={{ marginLeft: 4, color: 'var(--c-fg-subtle)' }}>
                      ({status.reason === 'not_logged_in' ? t('sync.reason.notLoggedIn') : t('sync.reason.unsupported')})
                    </span>
                  )}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
