import React from 'react';
import { allPlatformConfigs } from '@/platforms/configs';
import type { PlatformTargetOption, PlatformTargetSelection, UserProfile } from '@/shared/types';
import type { LoginStatus } from '../hooks/usePlatformLoginStatus';
import { useI18n } from '../i18n';

interface PlatformTargetsProps {
  selectedPlatformIds: readonly string[];
  selectedTargets: Record<string, PlatformTargetSelection>;
  onChange: (platformId: string, target?: PlatformTargetSelection) => void;
  targetOptions: Map<string, PlatformTargetOption[]>;
  loadingTargets: Set<string>;
  loginStatuses: Map<string, LoginStatus>;
  userProfiles: Map<string, UserProfile>;
}

export const PlatformTargets: React.FC<PlatformTargetsProps> = ({
  selectedPlatformIds,
  selectedTargets,
  onChange,
  targetOptions,
  loadingTargets,
  loginStatuses,
  userProfiles,
}) => {
  const { t } = useI18n();
  const targetPlatforms = selectedPlatformIds
    .map((id) => allPlatformConfigs.find((config) => config.id === id))
    .filter((config): config is NonNullable<typeof config> => !!config?.targetSelection);

  if (targetPlatforms.length === 0) return null;

  return (
    <div style={{
      background: 'var(--c-surface)',
      border: '1px solid var(--c-border)',
      borderRadius: 12,
      padding: 16,
      display: 'flex',
      flexDirection: 'column',
      gap: 12,
    }}>
      <div>
        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--c-fg)' }}>{t('targets.title')}</div>
        <div style={{ marginTop: 4, fontSize: 12, color: 'var(--c-fg-muted)' }}>
          {t('targets.desc')}
        </div>
      </div>

      {targetPlatforms.map((platform) => {
        const options = targetOptions.get(platform.id) ?? [];
        const selected = selectedTargets[platform.id];
        const loading = loadingTargets.has(platform.id);
        const loginStatus = loginStatuses.get(platform.id);
        const profile = userProfiles.get(platform.id);
        const disabled = loginStatus !== 'connected' || loading;

        return (
          <div key={platform.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--c-fg)' }}>{platform.name}</span>
              {profile?.username && (
                <span style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>@{profile.username}</span>
              )}
              {platform.targetSelection?.required && (
                <span style={{
                  fontSize: 11,
                  padding: '2px 6px',
                  borderRadius: 999,
                  background: 'var(--c-accent-muted)',
                  color: 'var(--c-accent-fg)',
                }}>
                  {t('targets.required')}
                </span>
              )}
            </div>

            <select
              value={selected?.id ?? ''}
              disabled={disabled || options.length === 0}
              onChange={(event) => {
                const nextId = event.target.value;
                const nextTarget = options.find((option) => option.id === nextId);
                onChange(platform.id, nextTarget ? { id: nextTarget.id, label: nextTarget.label } : undefined);
              }}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: 10,
                border: '1px solid var(--c-border)',
                background: disabled ? 'var(--c-elevated)' : 'var(--c-canvas)',
                color: 'var(--c-fg)',
                fontSize: 13,
              }}
            >
              <option value="">
                {loading
                  ? t('targets.loading')
                  : loginStatus !== 'connected'
                    ? t('targets.loginFirst')
                    : options.length === 0
                      ? t('targets.empty')
                      : platform.targetSelection?.placeholder ?? t('platform.chooseTarget')}
              </option>
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>

            {selected?.label && (
              <div style={{ fontSize: 12, color: 'var(--c-fg-muted)' }}>
                {t('targets.current', { label: selected.label })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
