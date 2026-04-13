import React, { useEffect, useState } from 'react';
import type { PlatformTargetOption, PlatformTargetSelection, UserProfile } from '@/shared/types';
import type { LoginStatus } from '../hooks/usePlatformLoginStatus';
import { usePlatforms } from '../hooks/usePlatforms';
import { useI18n } from '../i18n';

const TARGET_SLOT_WIDTH = 88;

interface PlatformGridProps {
  selected: string[];
  onChange: (ids: string[]) => void;
  loginStatuses: Map<string, LoginStatus>;
  userProfiles: Map<string, UserProfile>;
  selectedTargets: Record<string, PlatformTargetSelection>;
  onTargetChange: (platformId: string, target?: PlatformTargetSelection) => void;
  targetOptions: Map<string, PlatformTargetOption[]>;
  loadingTargets: Set<string>;
}

// ── Local platform logos (bundled in assets/logos/) ──────────────────────────
// Maps platform ID → logo filename (without extension).
// Platforms sharing the same brand reuse the same file.
const LOGO_FILE: Record<string, string> = {
  weibo:            'weibo',
  'weibo-article':  'weibo',
  twitter:          'twitter',
  xiaohongshu:      'xiaohongshu',
  douban:           'douban',
  maimai:           'maimai',
  linkedin:         'linkedin',
  okjike:           'okjike',
  'zsxq-post':      'zsxq',
  'zsxq-article':   'zsxq',
  toutiao:          'toutiao',
  'toutiao-article':'toutiao',
  'juejin-post':    'juejin',
  'juejin-article': 'juejin',
  xiaoheihe:        'xiaoheihe',
  facebook:         'facebook',
  threads:          'threads',
  bluesky:          'bluesky',
  reddit:           'reddit',
  instagram:        'instagram',
  'wechat-post':    'wechat',
  line:             'channels',
  telegram:         'channels',
  whatsapp:         'channels',
  zhihu:            'zhihu',
  'bilibili-post':  'bilibili',
  bilibili:         'bilibili',
  wechat:           'wechat',
  'baijiahao-post': 'baijiahao',
  'baijiahao-article': 'baijiahao',
  'substack-note':  'substack',
  'substack-article': 'substack',
  medium:           'medium.png',
  'naver-blog':     'naver-blog.svg',
  'brunch-story':   'brunch-story.svg',
  note:             'note.svg',
  csdn:             'csdn',
  sohu:             'sohu',
  sspai:            'sspai',
  wordpress:        'wordpress',
};

/** Resolve a local logo path for a platform (bundled PNG in assets/logos/). */
const logoUrl = (id: string): string | undefined => {
  const file = LOGO_FILE[id];
  if (!file) return undefined;
  // vite-plugin-static-copy copies src/assets/** → dist/assets/
  const resolvedFile = /\.[a-z0-9]+$/i.test(file) ? file : `${file}.png`;
  return chrome.runtime.getURL(`assets/logos/${resolvedFile}`);
};

// ── Sub-components ─────────────────────────────────────────────────────────

/** Platform logo from bundled local assets, fallback to colored initial */
const PlatformLogo: React.FC<{ id: string; name: string }> = ({ id, name }) => {
  const [failed, setFailed] = useState(false);
  const url = logoUrl(id);

  if (url && !failed) {
    return (
      <img
        src={url}
        alt={name}
        onError={() => setFailed(true)}
        style={{
          width: 20, height: 20, borderRadius: 5,
          objectFit: 'contain', flexShrink: 0,
          background: id === 'note' ? 'white' : 'var(--c-surface)',
          border: id === 'note' ? '1px solid var(--c-border)' : 'none',
          padding: id === 'note' ? 1 : 0,
        }}
      />
    );
  }
  // Fallback: colored initial
  return (
    <div style={{
      width: 20, height: 20, borderRadius: 5, flexShrink: 0,
      background: 'var(--c-elevated)', border: '1px solid var(--c-border)',
      color: 'var(--c-fg-muted)', fontSize: 10, fontWeight: 700,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      {name.charAt(0)}
    </div>
  );
};

/** User avatar with fallback */
const UserAvatar: React.FC<{ username: string; url?: string }> = ({ username, url }) => {
  const [failed, setFailed] = useState(false);
  if (url && !failed) {
    return (
      <img
        src={url}
        alt={username}
        onError={() => setFailed(true)}
        style={{
          width: 14, height: 14, borderRadius: '50%',
          objectFit: 'cover', flexShrink: 0,
        }}
      />
    );
  }
  return (
    <div style={{
      width: 14, height: 14, borderRadius: '50%', flexShrink: 0,
      background: 'var(--c-elevated)', border: '1px solid var(--c-border)',
      fontSize: 8, fontWeight: 700, color: 'var(--c-fg-muted)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      {username.charAt(0)}
    </div>
  );
};

/** Green checkbox */
const Checkbox: React.FC<{ checked: boolean; onChange: () => void }> = ({ checked, onChange }) => (
  <button
    onClick={(e) => { e.stopPropagation(); onChange(); }}
    style={{
      flexShrink: 0, width: 16, height: 16, borderRadius: 4,
      border: 'none', cursor: 'pointer',
      background: checked ? 'var(--c-accent)' : 'transparent',
      outline: `1.5px solid ${checked ? 'var(--c-accent)' : 'var(--c-border)'}`,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      transition: 'background .15s, outline-color .15s',
    }}
  >
    {checked && (
      <svg width="9" height="7" viewBox="0 0 9 7" fill="none">
        <path d="M1 3.5L3.5 6 8 1" stroke="white" strokeWidth="1.5"
          strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )}
  </button>
);

/** ExternalLink icon */
const ExternalLinkIcon = () => (
  <svg width="9" height="9" viewBox="0 0 12 12" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 2H2a1 1 0 00-1 1v7a1 1 0 001 1h7a1 1 0 001-1V7" />
    <path d="M8 1h3v3M11 1L6 6" />
  </svg>
);

// ── Main component ──────────────────────────────────────────────────────────

export const PlatformGrid: React.FC<PlatformGridProps> = ({
  selected, onChange, loginStatuses, userProfiles, selectedTargets, onTargetChange, targetOptions, loadingTargets,
}) => {
  const { t } = useI18n();
  const platforms = usePlatforms();
  const [isConnectedSelectionActive, setIsConnectedSelectionActive] = useState(false);

  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);

  const connectedIds = platforms
    .filter((p) => loginStatuses.get(p.id) === 'connected').map((p) => p.id);
  const allSelected = platforms.length > 0 && platforms.every((p) => selected.includes(p.id));
  const hasSelectedConnected = connectedIds.some((id) => selected.includes(id));

  useEffect(() => {
    if (isConnectedSelectionActive && !hasSelectedConnected) {
      setIsConnectedSelectionActive(false);
    }
  }, [hasSelectedConnected, isConnectedSelectionActive]);

  useEffect(() => {
    if (allSelected && isConnectedSelectionActive) {
      setIsConnectedSelectionActive(false);
    }
  }, [allSelected, isConnectedSelectionActive]);

  /** Open platform login page in a new tab */
  const openLogin = (e: React.MouseEvent, publishUrl: string) => {
    e.stopPropagation();
    const origin = new URL(publishUrl).origin;
    chrome.tabs.create({ url: origin });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Header row */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 13, color: 'var(--c-fg-muted)' }}>
            {t('platform.selected')}{' '}
            <span style={{ color: 'var(--c-fg)', fontWeight: 600 }}>{selected.length}</span>
            /{platforms.length}
          </span>
          {connectedIds.length > 0 && (
            <span style={{
              fontSize: 11, padding: '2px 7px', borderRadius: 20,
              background: 'var(--c-accent-muted)', color: 'var(--c-accent-fg)',
            }}>
              {t('platform.connectedCount', { count: connectedIds.length })}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 12 }}>
          <button
            onClick={() => {
              if (isConnectedSelectionActive) {
                onChange(selected.filter((id) => !connectedIds.includes(id)));
                setIsConnectedSelectionActive(false);
                return;
              }
              onChange(connectedIds);
              setIsConnectedSelectionActive(true);
            }}
            style={{ fontSize: 12, color: 'var(--c-accent-fg)', background: 'none', border: 'none', cursor: 'pointer' }}
          >
            {isConnectedSelectionActive ? t('action.clearSelection') : t('action.selectConnected')}
          </button>
          <button
            onClick={() => {
              setIsConnectedSelectionActive(false);
              onChange(allSelected ? [] : platforms.map((p) => p.id));
            }}
            style={{ fontSize: 12, color: 'var(--c-link)', background: 'none', border: 'none', cursor: 'pointer' }}
          >
            {allSelected ? t('action.deselectAll') : t('action.selectAll')}
          </button>
        </div>
      </div>

      {/* 2-column grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
        {platforms.map((platform) => {
          const isSelected = selected.includes(platform.id);
          const status = loginStatuses.get(platform.id) ?? 'checking';
          const profile = userProfiles.get(platform.id);
          const isConnected = status === 'connected';
          const isChecking = status === 'checking';
          const supportsTargetSelection = !!platform.targetSelection;
          const options = targetOptions.get(platform.id) ?? [];
          const loadingTargetOptions = loadingTargets.has(platform.id);
          const selectedTarget = selectedTargets[platform.id];
          const targetSelectDisabled = !isConnected || loadingTargetOptions || options.length === 0;
          const targetPlaceholder = !isSelected
            ? (platform.targetSelection?.placeholder ?? '选择目标')
            : loadingTargetOptions
              ? t('platform.loading')
              : !isConnected
                ? t('platform.notConnected')
                : options.length === 0
                  ? t('platform.noTarget')
                  : platform.targetSelection?.placeholder ?? t('platform.chooseTarget');

          return (
            <div
              key={platform.id}
              role="button"
              tabIndex={0}
              aria-pressed={isSelected}
              onClick={() => toggle(platform.id)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  toggle(platform.id);
                }
              }}
              style={{
                display: 'flex', alignItems: 'center', gap: 8, minWidth: 0,
                padding: '1.35px 10px 1.35px 5px', borderRadius: 8, cursor: 'pointer',
                textAlign: 'left', border: 'none',
                transition: 'background .1s, outline-color .1s',
                background: isSelected ? 'var(--c-accent-muted)' : 'var(--c-elevated)',
                outline: `1px solid ${isSelected ? 'var(--c-accent)' : 'var(--c-border)'}`,
              }}
            >
              {/* Checkbox */}
              <Checkbox checked={isSelected} onChange={() => toggle(platform.id)} />

              {/* Logo */}
              <PlatformLogo id={platform.id} name={platform.name} />

              {/* Text info */}
              <div style={{ flex: 1, minWidth: 0 }}>
                {/* Platform name + status dot */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                  <span style={{
                    fontSize: 12, fontWeight: 500, color: 'var(--c-fg)',
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    flexShrink: 0,
                    minWidth: 0,
                    maxWidth: supportsTargetSelection ? 108 : 96,
                  }}>
                    {platform.name}
                  </span>
                  <span style={{
                    width: 5, height: 5, borderRadius: '50%', flexShrink: 0,
                    background: isChecking ? 'var(--c-border)'
                      : isConnected ? 'var(--c-accent-fg)'
                      : 'var(--c-border)',
                    opacity: isChecking ? 0.6 : 1,
                  }} />
                  {supportsTargetSelection && (
                    <div style={{ marginLeft: 'auto', width: TARGET_SLOT_WIDTH, minWidth: 0, flexShrink: 1 }}>
                      <select
                        value={selectedTarget?.id ?? ''}
                        disabled={targetSelectDisabled}
                        onClick={(event) => event.stopPropagation()}
                        onMouseDown={(event) => event.stopPropagation()}
                        onChange={(event) => {
                          event.stopPropagation();
                          const nextId = event.target.value;
                          const nextTarget = options.find((option) => option.id === nextId);
                          onTargetChange(
                            platform.id,
                            nextTarget ? { id: nextTarget.id, label: nextTarget.label } : undefined,
                          );
                        }}
                        title={selectedTarget?.label ?? targetPlaceholder}
                        style={{
                          width: '100%',
                          padding: 0,
                          border: 'none',
                          background: 'transparent',
                          appearance: 'none',
                          WebkitAppearance: 'none',
                          MozAppearance: 'none',
                          color: isSelected ? 'var(--c-fg-muted)' : 'var(--c-fg-subtle)',
                          fontSize: 10,
                          lineHeight: 1.2,
                          cursor: targetSelectDisabled ? 'default' : 'pointer',
                          opacity: isSelected ? 1 : 0.72,
                          outline: 'none',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <option value="">{targetPlaceholder}</option>
                        {options.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {/* Connected: show avatar + username */}
                {isConnected && profile ? (
                  <div style={{
                    display: 'flex', alignItems: 'center', gap: 4, marginTop: 3,
                  }}>
                    <UserAvatar username={profile.username} url={profile.avatarUrl} />
                    <span style={{
                      fontSize: 10, color: 'var(--c-fg-muted)',
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      maxWidth: 60,
                    }}>
                      {profile.username}
                    </span>
                  </div>
                ) : isConnected ? (
                  // Connected but no profile yet
                  <span style={{ fontSize: 10, color: 'var(--c-accent-fg)', marginTop: 3, display: 'block' }}>
                    {t('platform.connected')}
                  </span>
                ) : isChecking ? (
                  <span style={{ fontSize: 10, color: 'var(--c-fg-subtle)', marginTop: 3, display: 'block' }}>
                    {t('platform.checking')}
                  </span>
                ) : (
                  /* Not logged in — show "添加" link */
                  <button
                    onClick={(e) => openLogin(e, platform.publishUrl)}
                    style={{
                      marginTop: 3, padding: 0, border: 'none',
                      background: 'transparent', cursor: 'pointer',
                      fontSize: 10, color: 'var(--c-fg-muted)',
                      transition: 'color .15s',
                    }}
                    onMouseEnter={(e) => {
                      (e.currentTarget as HTMLButtonElement).style.color = 'var(--c-link)';
                    }}
                    onMouseLeave={(e) => {
                      (e.currentTarget as HTMLButtonElement).style.color = 'var(--c-fg-muted)';
                    }}
                  >
                    {t('platform.add')}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
