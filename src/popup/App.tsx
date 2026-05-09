import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import type { ContentType, PlatformTargetSelection } from '@/shared/types';
import { allPlatformConfigs } from '@/platforms/configs';
import { AIWorkspaceShell, useAIWorkspaceController } from './components/ai';
import { ContentEditor } from './components/ContentEditor';
import { ArticleImporter } from './components/ArticleImporter';
import { PlatformGrid } from './components/PlatformGrid';
import { SyncStatus } from './components/SyncStatus';
import { FileTree } from './components/FileTree';
import { ThemeAmbience } from './components/ThemeAmbience';
import { useSyncState } from './hooks/useSyncState';
import { useDraftAutoSave, clearDraft } from './hooks/useDraft';
import { usePlatformLoginStatus } from './hooks/usePlatformLoginStatus';
import { useUserProfiles } from './hooks/useUserProfiles';
import { usePlatformTargets } from './hooks/usePlatformTargets';
import { useTheme, type ThemeMode } from './hooks/useTheme';
import { useFileTree } from './hooks/useFileTree';
import { useAutoHideScrollbar } from './hooks/useAutoHideScrollbar';
import { usePlatformVariants } from './hooks/usePlatformVariants';
import { VariantStatusBar } from './components/VariantStatusBar';
import { DistributionGallery } from './components/DistributionGallery';
import type { FileEntry } from './hooks/useFileTree';
import type { AgentApprovalRequest } from './lib/agentRuntime';
import { useI18n, type LanguageCode } from './i18n';
import { agentDB } from './lib/agentDB';
import { chatDB } from './lib/chatDB';
import { buildStagedReviewDiff } from './lib/reviewDiff';
import { appendTaskSnapshots, buildTaskSnapshotEvents } from './lib/taskSnapshots';

// ── Icons ──────────────────────────────────────────────────────────────────

const SunIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="5"/>
    <line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/>
    <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/>
    <line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/>
    <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
  </svg>
);

const MoonIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
  </svg>
);

const MonitorIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="3" width="20" height="14" rx="2" ry="2"/>
    <line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>
  </svg>
);

const CloudSunIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 2v2" />
    <path d="m4.93 4.93 1.41 1.41" />
    <path d="M20 12h2" />
    <path d="m19.07 4.93-1.41 1.41" />
    <path d="M15 14a4 4 0 1 0-7.9 1.06A3.5 3.5 0 1 0 8.5 22H17a4 4 0 0 0 0-8 5 5 0 0 0-2-.42" />
  </svg>
);

const MoonStarIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    <path d="M18 2v4" />
    <path d="M16 4h4" />
  </svg>
);

const CloudRainIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M16 13a4 4 0 0 0-.88-7.9A5 5 0 0 0 5 8a4 4 0 0 0 1 7.87" />
    <path d="M8 19v2" />
    <path d="M12 17v4" />
    <path d="M16 19v2" />
  </svg>
);

const RefreshIcon = () => (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor">
    <path d="M8 2.5A5.5 5.5 0 1 0 13.5 8H12a4 4 0 1 1-1.172-2.828L9.414 6.586A.5.5 0 0 0 9.707 7.5H13.5a.5.5 0 0 0 .5-.5V3.207a.5.5 0 0 0-.854-.354L12.12 3.88A5.48 5.48 0 0 0 8 2.5z"/>
  </svg>
);

// ── Theme picker dropdown ──────────────────────────────────────────────────

const ThemePicker: React.FC<{ mode: ThemeMode; setMode: (m: ThemeMode) => void }> = ({ mode, setMode }) => {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const themeOptions: { mode: ThemeMode; label: string; icon: React.ReactNode }[] = [
    { mode: 'system', label: t('theme.system'), icon: <MonitorIcon /> },
    { mode: 'light', label: t('theme.light'), icon: <SunIcon /> },
    { mode: 'night', label: t('theme.night'), icon: <MoonIcon /> },
    { mode: 'sunny', label: t('theme.sunny'), icon: <CloudSunIcon /> },
    { mode: 'moonlight', label: t('theme.moonlight'), icon: <MoonStarIcon /> },
    { mode: 'rainy', label: t('theme.rainy'), icon: <CloudRainIcon /> },
  ];

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const current = themeOptions.find((o) => o.mode === mode) ?? themeOptions[0];

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        onClick={() => setOpen(!open)}
        title={t('theme.switch')}
        style={{
          display: 'flex', alignItems: 'center', gap: 6,
          fontSize: 13, color: 'var(--c-fg-muted)',
          background: 'var(--c-elevated)', border: '1px solid var(--c-border)',
          borderRadius: 8, padding: '6px 11px', cursor: 'pointer',
          transition: 'color .15s, border-color .15s',
        }}
        onMouseEnter={(e) => {
          (e.currentTarget as HTMLButtonElement).style.color = 'var(--c-fg)';
          (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--c-fg-muted)';
        }}
        onMouseLeave={(e) => {
          (e.currentTarget as HTMLButtonElement).style.color = 'var(--c-fg-muted)';
          (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--c-border)';
        }}
      >
        {current.icon}
        <span style={{ fontSize: 12 }}>{current.label}</span>
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
          <path d="M2 3.5l3 3 3-3"/>
        </svg>
      </button>

      {open && (
        <div style={{
          position: 'absolute', top: 'calc(100% + 6px)', right: 0,
          background: 'var(--c-surface)', border: '1px solid var(--c-border)',
          borderRadius: 10, padding: 4, minWidth: 180,
          boxShadow: '0 8px 24px var(--c-shadow-sm)',
          zIndex: 100,
        }}>
          {themeOptions.map(({ mode: m, label, icon }) => (
            <button
              key={m}
              onClick={() => { setMode(m); setOpen(false); }}
              style={{
                display: 'flex', alignItems: 'center', gap: 9,
                width: '100%', padding: '8px 12px', borderRadius: 7,
                fontSize: 13, cursor: 'pointer', border: 'none',
                background: mode === m ? 'var(--c-elevated)' : 'transparent',
                color: mode === m ? 'var(--c-fg)' : 'var(--c-fg-muted)',
                transition: 'background .1s, color .1s',
              }}
              onMouseEnter={(e) => {
                if (m !== mode) {
                  (e.currentTarget as HTMLButtonElement).style.background = 'var(--c-elevated)';
                  (e.currentTarget as HTMLButtonElement).style.color = 'var(--c-fg)';
                }
              }}
              onMouseLeave={(e) => {
                if (m !== mode) {
                  (e.currentTarget as HTMLButtonElement).style.background = 'transparent';
                  (e.currentTarget as HTMLButtonElement).style.color = 'var(--c-fg-muted)';
                }
              }}
            >
              {icon}
              <span>{label}</span>
              {mode === m && (
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ marginLeft: 'auto' }}>
                  <path d="M2 6l3 3 5-5"/>
                </svg>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

const GlobeIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10" />
    <path d="M2 12h20" />
    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
  </svg>
);

const LanguagePicker: React.FC<{
  locale: LanguageCode;
  setLocale: (locale: LanguageCode) => void;
}> = ({ locale, setLocale }) => {
  const { t, languages } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = languages.find((language) => language.code === locale) ?? languages[0];

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        onClick={() => setOpen(!open)}
        title={t('language.switch')}
        style={{
          display: 'flex', alignItems: 'center', gap: 6,
          fontSize: 13, color: 'var(--c-fg-muted)',
          background: 'var(--c-elevated)', border: '1px solid var(--c-border)',
          borderRadius: 8, padding: '6px 11px', cursor: 'pointer',
          transition: 'color .15s, border-color .15s',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.color = 'var(--c-fg)';
          e.currentTarget.style.borderColor = 'var(--c-fg-muted)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.color = 'var(--c-fg-muted)';
          e.currentTarget.style.borderColor = 'var(--c-border)';
        }}
      >
        <GlobeIcon />
        <span style={{ fontSize: 12 }}>{current.label}</span>
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
          <path d="M2 3.5l3 3 3-3"/>
        </svg>
      </button>

      {open && (
        <div style={{
          position: 'absolute', top: 'calc(100% + 6px)', right: 0,
          background: 'var(--c-surface)', border: '1px solid var(--c-border)',
          borderRadius: 10, padding: 4, minWidth: 160,
          boxShadow: '0 8px 24px var(--c-shadow-sm)',
          zIndex: 100,
        }}>
          {languages.map((language) => (
            <button
              key={language.code}
              onClick={() => { setLocale(language.code); setOpen(false); }}
              style={{
                display: 'flex', alignItems: 'center', gap: 9,
                width: '100%', padding: '8px 12px', borderRadius: 7,
                fontSize: 13, cursor: 'pointer', border: 'none',
                background: locale === language.code ? 'var(--c-elevated)' : 'transparent',
                color: locale === language.code ? 'var(--c-fg)' : 'var(--c-fg-muted)',
                transition: 'background .1s, color .1s',
              }}
              onMouseEnter={(e) => {
                if (language.code !== locale) {
                  e.currentTarget.style.background = 'var(--c-elevated)';
                  e.currentTarget.style.color = 'var(--c-fg)';
                }
              }}
              onMouseLeave={(e) => {
                if (language.code !== locale) {
                  e.currentTarget.style.background = 'transparent';
                  e.currentTarget.style.color = 'var(--c-fg-muted)';
                }
              }}
            >
              <span>{language.label}</span>
              {locale === language.code && (
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ marginLeft: 'auto' }}>
                  <path d="M2 6l3 3 5-5"/>
                </svg>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

type CreateContentMode = 'file' | 'import';

interface CreateContentModalProps {
  open: boolean;
  folderLabel: string;
  importer: React.ReactNode;
  onClose: () => void;
  onCreateFile: (name: string) => Promise<boolean> | boolean;
}

const CreateContentModal: React.FC<CreateContentModalProps> = ({
  open,
  folderLabel,
  importer,
  onClose,
  onCreateFile,
}) => {
  const { t } = useI18n();
  const [mode, setMode] = useState<CreateContentMode>('file');
  const [fileName, setFileName] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode('file');
    setFileName('');
  }, [open]);

  useEffect(() => {
    if (open && mode === 'file') inputRef.current?.focus();
  }, [mode, open]);

  useEffect(() => {
    if (!open) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [onClose, open]);

  if (!open) return null;

  const createFile = async () => {
    const nextName = fileName.trim();
    if (!nextName || isCreating) return;
    setIsCreating(true);
    const ok = await onCreateFile(nextName);
    setIsCreating(false);
    if (ok) onClose();
  };

  const tabButton = (tabMode: CreateContentMode, label: string) => {
    const selected = mode === tabMode;
    return (
      <button
        type="button"
        aria-pressed={selected}
        onClick={() => setMode(tabMode)}
        style={{
          flex: 1,
          height: 40,
          border: selected ? '1px solid var(--c-border)' : '1px solid transparent',
          borderRadius: 10,
          background: selected ? 'var(--c-surface)' : 'transparent',
          color: selected ? 'var(--c-fg)' : 'var(--c-fg-muted)',
          fontSize: 13.5,
          fontWeight: selected ? 700 : 600,
          cursor: 'pointer',
          boxShadow: selected ? '0 1px 6px var(--c-shadow-sm)' : 'none',
          transition: 'background .15s, color .15s, border-color .15s, box-shadow .15s',
        }}
      >
        {label}
      </button>
    );
  };

  return (
    <div
      role="presentation"
      onMouseDown={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 500,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        background: 'rgba(32, 30, 27, 0.24)',
        backdropFilter: 'blur(8px)',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('createContent.title')}
        onMouseDown={(event) => event.stopPropagation()}
        style={{
          width: 'min(520px, 100%)',
          borderRadius: 14,
          background: 'var(--c-panel)',
          border: '1px solid var(--c-border)',
          boxShadow: '0 22px 70px rgba(0, 0, 0, 0.22)',
          overflow: 'hidden',
        }}
      >
        <div style={{
          padding: '18px 20px 14px',
          borderBottom: '1px solid var(--c-border)',
          display: 'flex',
          alignItems: 'flex-start',
          gap: 12,
        }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h3 style={{ margin: 0, fontSize: 17, lineHeight: 1.25, color: 'var(--c-fg)' }}>
              {t('createContent.title')}
            </h3>
            <p style={{ margin: '6px 0 0', fontSize: 12.5, color: 'var(--c-fg-muted)' }}>
              {t('fileTree.currentDir', { name: folderLabel })}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('fileTree.cancel')}
            style={{
              width: 30,
              height: 30,
              border: 'none',
              borderRadius: 8,
              background: 'transparent',
              color: 'var(--c-fg-muted)',
              cursor: 'pointer',
              fontSize: 20,
              lineHeight: '30px',
            }}
          >
            ×
          </button>
        </div>

        <div style={{ padding: 20 }}>
          <div style={{
            display: 'flex',
            gap: 4,
            padding: 4,
            borderRadius: 14,
            background: 'color-mix(in srgb, var(--c-elevated) 82%, var(--c-surface) 18%)',
            border: 'none',
            marginBottom: 18,
          }}>
            {tabButton('file', t('fileTree.newFile'))}
            {tabButton('import', t('import.link'))}
          </div>

          <div style={{ minHeight: 132 }}>
            {mode === 'file' ? (
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--c-fg)', marginBottom: 8 }}>
                  {t('createContent.fileName')}
                </label>
                <input
                  ref={inputRef}
                  value={fileName}
                  onChange={(event) => setFileName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void createFile();
                  }}
                  placeholder={t('fileTree.fileNamePlaceholder')}
                  style={{
                    width: '100%',
                    height: 42,
                    padding: '0 12px',
                    boxSizing: 'border-box',
                    border: '1px solid var(--c-border)',
                    borderRadius: 9,
                    background: 'var(--c-surface)',
                    color: 'var(--c-fg)',
                    fontSize: 13,
                    outline: 'none',
                  }}
                />
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  marginTop: 18,
                }}>
                  <span style={{ fontSize: 11.5, color: 'var(--c-fg-subtle)' }}>
                    {t('fileTree.createHint')}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <button
                      type="button"
                      onClick={onClose}
                      style={{
                        height: 34,
                        padding: '0 13px',
                        borderRadius: 8,
                        border: '1px solid var(--c-border)',
                        background: 'transparent',
                        color: 'var(--c-fg-muted)',
                        cursor: 'pointer',
                        fontSize: 12.5,
                      }}
                    >
                      {t('fileTree.cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={!fileName.trim() || isCreating}
                      onClick={() => void createFile()}
                      style={{
                        height: 34,
                        padding: '0 14px',
                        borderRadius: 8,
                        border: 'none',
                        background: isCreating ? 'var(--c-fg-subtle)' : 'var(--c-fg)',
                        color: 'var(--c-surface)',
                        cursor: !fileName.trim() || isCreating ? 'default' : 'pointer',
                        opacity: !fileName.trim() ? 0.6 : 1,
                        fontSize: 12.5,
                        fontWeight: 600,
                      }}
                    >
                      {isCreating ? t('fileTree.creating') : t('fileTree.createFile')}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              importer
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

// ── App ───────────────────────────────────────────────────────────────────

const APP_LOGO_URL = chrome.runtime.getURL('assets/icons/meloo-icon-48.png');
const EDITOR_CONTENT_TYPE: ContentType = 'article';

const getPlatformJobContentType = (platformId: string): ContentType => {
  const config = allPlatformConfigs.find((platform) => platform.id === platformId);
  if (!config) return 'article';
  if (config.contentTypes.includes('post')) return 'post';
  if (config.contentTypes.includes('podcast')) return 'podcast';
  return 'article';
};

const buildImportedDraftBaseName = (rawTitle: string) => {
  const cleaned = rawTitle
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);

  return cleaned || 'Imported article';
};

const buildUniqueImportedFileName = (baseName: string, existingNames: string[]) => {
  const existing = new Set(existingNames.map((name) => name.toLowerCase()));
  let candidate = `${baseName}.md`;
  let suffix = 2;

  while (existing.has(candidate.toLowerCase())) {
    candidate = `${baseName} ${suffix}.md`;
    suffix += 1;
  }

  return candidate;
};

const hasReviewableContentApproval = (approval: AgentApprovalRequest) => {
  const sourceTitle = approval.payload.sourceTitle ?? '';
  const sourceContent = approval.payload.sourceContent ?? '';
  const proposalTitle = approval.payload.title?.trim() ? approval.payload.title : sourceTitle;
  const proposalContent = approval.payload.content ?? sourceContent;

  if (!sourceTitle.trim() && !sourceContent.trim()) {
    return false;
  }

  return buildStagedReviewDiff(sourceTitle, proposalTitle, sourceContent, proposalContent).changeBlocks.length > 0;
};

export const App: React.FC = () => {
  const { locale, setLocale, t } = useI18n();
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [coverImageDataUrl, setCoverImageDataUrl] = useState<string | undefined>();
  const [imageDataUrls, setImageDataUrls] = useState<string[]>([]);
  const [audioDataUrl, setAudioDataUrl] = useState<string | undefined>();
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>([]);
  const [selectedTargets, setSelectedTargets] = useState<Record<string, PlatformTargetSelection>>({});
  const [autoPublish, setAutoPublish] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [createDialogParentPath, setCreateDialogParentPath] = useState<string | null>(null);
  const [stagedContentReview, setStagedContentReview] = useState<{
    approval: AgentApprovalRequest;
    resolve: (status: 'accepted' | 'rejected') => Promise<void> | void;
  } | null>(null);

  const { mode: themeMode, setMode: setThemeMode } = useTheme();
  const editorScroll = useAutoHideScrollbar();
  const platformScroll = useAutoHideScrollbar();
  const filesRef = useRef<FileEntry[]>([]);
  const titleRef = useRef(title);
  const contentRef = useRef(content);
  const insertEditorContentRef = useRef<((text: string) => void) | null>(null);
  const selectedPlatformsRef = useRef(selectedPlatforms);
  const activeFileRef = useRef<FileEntry | null>(null);
  const autoPublishRef = useRef(autoPublish);

  const {
    dirHandle, files, folders, activeFile, currentFile, fileSyncState, permState,
    isLoading: fileTreeLoading, error: fileTreeError,
    bindDirectory, unbindDirectory, requestPermission,
    openFile, notifyDocumentChange, startNewDraft,
    createFile, createMarkdownDocument, createFolder, deleteFile, renameFile, deleteFolder, renameFolder,
  } = useFileTree({
    onExternalChange: (newContent, fileTitle) => {
      setContent(newContent);
      if (fileTitle) setTitle(fileTitle);
    },
  });

  useEffect(() => {
    filesRef.current = files;
  }, [files]);

  useEffect(() => {
    titleRef.current = title;
  }, [title]);

  useEffect(() => {
    contentRef.current = content;
  }, [content]);

  useEffect(() => {
    selectedPlatformsRef.current = selectedPlatforms;
  }, [selectedPlatforms]);

  useEffect(() => {
    setSelectedTargets((prev) => {
      const keepIds = new Set(selectedPlatforms);
      const next = Object.fromEntries(
        Object.entries(prev).filter(([platformId]) => keepIds.has(platformId)),
      ) as Record<string, PlatformTargetSelection>;
      return Object.keys(next).length === Object.keys(prev).length ? prev : next;
    });
  }, [selectedPlatforms]);

  useEffect(() => {
    activeFileRef.current = activeFile;
  }, [activeFile]);

  useEffect(() => {
    autoPublishRef.current = autoPublish;
  }, [autoPublish]);

  useDraftAutoSave({
    contentType: EDITOR_CONTENT_TYPE,
    title,
    content,
    coverImageDataUrl,
    imageDataUrls,
    audioDataUrl,
    selectedPlatformIds: selectedPlatforms,
    selectedTargets,
    enabled: activeFile === null,
  });
  const { syncing, statuses, startSync, startSyncAdapted } = useSyncState();
  const { statuses: loginStatuses, refresh: refreshLogin } = usePlatformLoginStatus();

  // Platform variants hook for adaptation layer
  const {
    variants,
    sourceVersion,
    isGenerating,
    triggerRegenerate,
    lockVariant,
    unlockVariant,
    skipVariant,
    unskipVariant,
    updateVariant,
  } = usePlatformVariants({
    contentType: EDITOR_CONTENT_TYPE,
    title,
    content,
    coverImageDataUrl,
    imageDataUrls,
    audioDataUrl,
    selectedPlatformIds: selectedPlatforms,
    selectedTargets,
  });
  const userProfiles = useUserProfiles(loginStatuses);
  const targetFetchPlatformIds = useMemo(
    () => Array.from(new Set(selectedPlatforms)),
    [selectedPlatforms],
  );
  const { targetOptions, loadingTargets } = usePlatformTargets(loginStatuses, targetFetchPlatformIds);

  useEffect(() => {
    setSelectedTargets((prev) => {
      let changed = false;
      const next = { ...prev };

      selectedPlatforms.forEach((platformId) => {
        const config = allPlatformConfigs.find((platform) => platform.id === platformId);
        if (!config?.targetSelection?.required) return;

        const options = targetOptions.get(platformId) ?? [];
        if (options.length === 0) return;

        const current = next[platformId];
        const currentStillValid = current && options.some((option) => option.id === current.id);
        if (currentStillValid) return;

        next[platformId] = { id: options[0].id, label: options[0].label };
        changed = true;
      });

      return changed ? next : prev;
    });
  }, [targetOptions, selectedPlatforms]);

  const requiredTargetPlatformIds = selectedPlatforms.filter((platformId) => {
    const config = allPlatformConfigs.find((platform) => platform.id === platformId);
    return config?.targetSelection?.required;
  });
  const missingRequiredTargets = requiredTargetPlatformIds.filter((platformId) => !selectedTargets[platformId]?.id);
  const allSelectedPlatformsHaveVariants = selectedPlatforms.every((platformId) => variants.has(platformId));

  const canSync = !syncing && selectedPlatforms.length > 0 && content.trim().length > 0 && missingRequiredTargets.length === 0;
  const syncButtonDisabled = !canSync || !allSelectedPlatformsHaveVariants;
  const countSuffix = selectedPlatforms.length > 0
    ? t('action.countSuffix', { count: selectedPlatforms.length })
    : '';
  const syncButtonLabel = syncing
    ? t('action.syncing')
    : autoPublish
      ? t('action.syncPublish', { countSuffix })
      : t('action.syncFill', { countSuffix });

  const syncActiveFileDocument = (nextTitle: string, nextContent: string) => {
    if (activeFile) {
      notifyDocumentChange({
        title: nextTitle,
        content: nextContent,
      });
    }
  };

  const getApprovalSourceFileName = (approval: AgentApprovalRequest) => approval.payload.sourceFileName?.trim() || '';
  const getApprovalTargetFileName = (approval: AgentApprovalRequest) => (
    approval.payload.targetFileName?.trim() || getApprovalSourceFileName(approval)
  );

  const openApprovalFileIfNeeded = async (fileName: string) => {
    if (!fileName) return;
    if (activeFileRef.current?.name === fileName) return;

    const entry = filesRef.current.find((file) => file.name === fileName);
    if (!entry) return;

    await openFile(entry, {
      title: titleRef.current,
      content: contentRef.current,
    });
  };

  const openApprovalSourceIfNeeded = async (approval: AgentApprovalRequest) => {
    await openApprovalFileIfNeeded(getApprovalSourceFileName(approval));
  };

  const openApprovalTargetIfNeeded = async (approval: AgentApprovalRequest) => {
    await openApprovalFileIfNeeded(getApprovalTargetFileName(approval));
  };

  const handleEditorTitleChange = (newTitle: string) => {
    setTitle(newTitle);
    syncActiveFileDocument(newTitle, content);
  };

  const handleEditorContentChange = (newContent: string) => {
    setContent(newContent);
    syncActiveFileDocument(title, newContent);
  };

  const handleInsertEditorContent = useCallback((text: string) => {
    if (!text) return;

    if (insertEditorContentRef.current) {
      insertEditorContentRef.current(text);
      return;
    }

    const nextContent = `${contentRef.current}${text}`;
    setContent(nextContent);
    syncActiveFileDocument(titleRef.current, nextContent);
  }, []);

  const handleOpenFile = (entry: FileEntry) => {
    void openFile(entry, { title, content });
  };

  const createDialogFolderLabel = createDialogParentPath
    ? createDialogParentPath
    : t('fileTree.root');

  const handleCreateDialogFile = async (name: string) => {
    const parentPath = createDialogParentPath ?? '';
    const entry = await createFile(name, parentPath);
    if (!entry) return false;
    await openFile(entry, { title: '', content: '' });
    return true;
  };

  const handleImportArticle = async (importedTitle: string, importedContent: string, parentPath: string) => {
    const nextDocument = {
      title: importedTitle,
      content: importedContent,
    };

    if (dirHandle && permState === 'granted') {
      const baseName = buildImportedDraftBaseName(importedTitle);
      const fileName = buildUniqueImportedFileName(
        baseName,
        filesRef.current
          .filter((file) => file.parentPath === parentPath)
          .map((file) => file.baseName),
      );
      const entry = await createMarkdownDocument(
        fileName,
        nextDocument,
        { title: titleRef.current, content: contentRef.current },
        parentPath,
      );

      if (entry) {
        return;
      }
    }

    await startNewDraft({ title: titleRef.current, content: contentRef.current });
    setTitle(importedTitle);
    setContent(importedContent);
  };

  const handleSync = async () => {
    // Gallery 模式：打开 Gallery 让用户确认
    if (variants.size > 0) {
      setGalleryOpen(true);
      return;
    }

    // 兜底：直接分发（当没有 variants 时）
    const groupedPlatformIds = selectedPlatforms.reduce<Record<string, string[]>>((groups, platformId) => {
      const groupContentType = getPlatformJobContentType(platformId);
      const key = groupContentType;
      if (!groups[key]) groups[key] = [];
      groups[key].push(platformId);
      return groups;
    }, {});

    const jobs = Object.entries(groupedPlatformIds).map(([groupContentType, platformIds]) => ({
      id: crypto.randomUUID(),
      contentType: groupContentType as ContentType,
      title: title || undefined,
      content,
      coverImageDataUrl,
      imageDataUrls,
      audioDataUrl,
      platformIds,
      targets: selectedTargets,
      autoPublish,
    }));

    await startSync(jobs);
    await clearDraft();
  };

  // AI Workspace Controller - defined after all referenced functions
  const appContext = {
    contentType: EDITOR_CONTENT_TYPE,
    title,
    content,
    files,
    activeFile,
    selectedPlatforms,
    loginStatuses,
    onApplyContent: handleEditorContentChange,
    onInsertContentAtCursor: handleInsertEditorContent,
    onApplyTitle: handleEditorTitleChange,
    onOpenFile: (fileName: string) => {
      const entry = filesRef.current.find(f => f.name === fileName);
      if (entry) handleOpenFile(entry);
    },
    onCreateFile: (fileName: string) => {
      void createFile(fileName);
    },
    onRenameFile: (fileName: string, newFileName: string) => {
      const entry = filesRef.current.find(f => f.name === fileName);
      if (entry) {
        void renameFile(entry, newFileName);
      }
    },
    onDeleteFile: (fileName: string) => {
      const entry = filesRef.current.find(f => f.name === fileName);
      if (entry) {
        void deleteFile(entry);
      }
    },
    onSetContentType: () => {},
    onSelectPlatforms: setSelectedPlatforms,
    onToggleAutoPublish: setAutoPublish,
    onTriggerSync: () => {
      void handleSync();
    },
    onStageContentReview: (approval: AgentApprovalRequest, resolve: (status: 'accepted' | 'rejected') => Promise<void> | void) => {
      setStagedContentReview({ approval, resolve });
    },
    onClearStagedContentReview: (approvalId: string) => {
      setStagedContentReview((current) =>
        current?.approval.id === approvalId ? null : current
      );
    },
    getCurrentState: () => ({
      contentType: EDITOR_CONTENT_TYPE,
      title: titleRef.current,
      content: contentRef.current,
      files: filesRef.current,
      activeFile: activeFileRef.current,
      selectedPlatforms: selectedPlatformsRef.current,
      autoPublish: autoPublishRef.current,
    }),
  };

  const { state: aiState, actions: aiActions, renderMarkdown } = useAIWorkspaceController(appContext);

  const patchChatSessionsForApproval = async (
    approval: AgentApprovalRequest,
    nextStatus: 'accepted' | 'rejected',
  ) => {
    const sessions = await chatDB.sessions.toArray();
    const nextToolStatus: 'complete' | 'error' = nextStatus === 'accepted' ? 'complete' : 'error';
    const nextTodoStatus: 'completed' | 'failed' = nextStatus === 'accepted' ? 'completed' : 'failed';

    await Promise.all(
      sessions.map(async (session) => {
        let changed = false;
        const nextMessages = session.messages.map((message) => {
          if (!message.approvalRequests?.some((entry) => entry.id === approval.id)) {
            return message;
          }

          changed = true;
          const approvalRequests = message.approvalRequests.map((entry) =>
            entry.id === approval.id ? { ...entry, status: nextStatus, updatedAt: Date.now() } : entry,
          );
          const toolSteps = message.toolSteps?.map((step) =>
            step.status === 'waiting_approval' ? { ...step, status: nextToolStatus } : step,
          );
          const todos = message.todos?.map((todo) =>
            todo.status === 'waiting_approval' ? { ...todo, status: nextTodoStatus } : todo,
          );

          return {
            ...message,
            approvalRequests,
            toolSteps,
            todos,
            taskSnapshots: appendTaskSnapshots(
              message.taskSnapshots,
              buildTaskSnapshotEvents(
                {
                  approvalRequests,
                  toolSteps,
                  todos,
                },
                {
                  approvalRequests: message.approvalRequests,
                  toolSteps: message.toolSteps,
                  todos: message.todos,
                },
              ),
            ),
          };
        });

        if (!changed) return;

        await chatDB.sessions.put({
          ...session,
          messages: nextMessages,
          updatedAt: Date.now(),
        });
      }),
    );
  };

  const resolveApprovalLocally = async (
    approval: AgentApprovalRequest,
    nextStatus: 'accepted' | 'rejected',
    overrides?: {
      title?: string;
      content?: string;
    },
  ) => {
    if (nextStatus === 'accepted') {
      await openApprovalTargetIfNeeded(approval);
      const nextTitle = overrides?.title?.trim()
        ? overrides.title
        : approval.payload.title?.trim()
          ? approval.payload.title
          : approval.payload.sourceTitle ?? titleRef.current;
      const nextContent = overrides?.content?.trim()
        ? overrides.content
        : approval.payload.content?.trim()
          ? approval.payload.content
          : approval.payload.sourceContent ?? contentRef.current;

      setTitle(nextTitle);
      setContent(nextContent);
      syncActiveFileDocument(nextTitle, nextContent);
    }

    await agentDB.approvals.put({
      ...approval,
      status: nextStatus,
      updatedAt: Date.now(),
    });

    if (approval.taskId) {
      const task = await agentDB.tasks.get(approval.taskId);
      if (task) {
        await agentDB.tasks.put({
          ...task,
          status: nextStatus === 'accepted' ? 'completed' : 'cancelled',
          updatedAt: Date.now(),
        });
      }
    }

    await patchChatSessionsForApproval(approval, nextStatus);
    window.dispatchEvent(
      new CustomEvent('meloo-agent-approval-updated', {
        detail: {
          approvalId: approval.id,
          status: nextStatus,
        },
      }),
    );
  };

  useEffect(() => {
    if (!stagedContentReview) return;
    if (hasReviewableContentApproval(stagedContentReview.approval)) return;

    let cancelled = false;

    const clearInvalidReview = async () => {
      await resolveApprovalLocally(stagedContentReview.approval, 'rejected');
      if (!cancelled) {
        setStagedContentReview((current) =>
          current?.approval.id === stagedContentReview.approval.id ? null : current,
        );
      }
    };

    void clearInvalidReview();

    return () => {
      cancelled = true;
    };
  }, [stagedContentReview]);

  useEffect(() => {
    if (!stagedContentReview) return;

    const targetFileName = getApprovalTargetFileName(stagedContentReview.approval);
    if (!targetFileName) return;
    if (activeFile?.name === targetFileName) return;

    setStagedContentReview((current) =>
      current?.approval.id === stagedContentReview.approval.id ? null : current,
    );
  }, [activeFile?.name, stagedContentReview]);

  useEffect(() => {
    if (stagedContentReview) return;

    let cancelled = false;

    const restorePendingApproval = async () => {
      const approvals = await agentDB.approvals
        .filter(
          (entry) =>
            entry.kind === 'content_apply' &&
            entry.status === 'pending' &&
            entry.payload.applyMode !== 'insert_at_cursor',
        )
        .toArray();

      if (!approvals.length || cancelled) return;

      const invalidApprovals = approvals.filter((approval) => !hasReviewableContentApproval(approval));
      if (invalidApprovals.length > 0) {
        await Promise.all(
          invalidApprovals.map((approval) =>
            agentDB.approvals.put({
              ...approval,
              status: 'rejected',
              updatedAt: Date.now(),
            }),
          ),
        );
      }

      const reviewableApprovals = approvals.filter(hasReviewableContentApproval);
      if (!reviewableApprovals.length || cancelled) return;

      const activeTargetFileName = activeFileRef.current?.name?.trim() || '';
      const contextualApprovals = activeTargetFileName
        ? reviewableApprovals.filter((approval) => getApprovalTargetFileName(approval) === activeTargetFileName)
        : reviewableApprovals.filter((approval) => !getApprovalTargetFileName(approval));
      if (!contextualApprovals.length || cancelled) return;

      const nextApproval = [...contextualApprovals].sort((a, b) => b.updatedAt - a.updatedAt)[0];

      if (!nextApproval || cancelled) return;

      setStagedContentReview({
        approval: nextApproval,
        resolve: async (status) => {
          await resolveApprovalLocally(nextApproval, status);
        },
      });
    };

    void restorePendingApproval();

    return () => {
      cancelled = true;
    };
  }, [stagedContentReview, activeFile?.name]);

  const handleAcceptStagedReview = async (nextTitle?: string, nextContent?: string) => {
    if (!stagedContentReview) return;
    await resolveApprovalLocally(stagedContentReview.approval, 'accepted', {
      title: nextTitle,
      content: nextContent,
    });
    setStagedContentReview(null);
  };

  const handleRejectStagedReview = async () => {
    if (!stagedContentReview) return;
    await resolveApprovalLocally(stagedContentReview.approval, 'rejected');
    setStagedContentReview(null);
  };

  const stagedReviewMatchesContext = Boolean(
    !stagedContentReview || !getApprovalTargetFileName(stagedContentReview.approval) ||
      getApprovalTargetFileName(stagedContentReview.approval) === activeFile?.name,
  );

  return (
    <div style={{ height: '100vh', overflow: 'hidden', display: 'flex', flexDirection: 'column', position: 'relative' }}>
      <ThemeAmbience mode={themeMode} />

      <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
      {/* ── Nav bar ─────────────────────────────────────────────────── */}
      <header style={{
        flexShrink: 0,
        background: 'var(--c-nav)',
        backdropFilter: 'none',
        zIndex: 50,
      }}>
        <div style={{
          maxWidth: 1500, margin: '0 auto', padding: '0 20px',
          height: 56, display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        }}>
          {/* Logo */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <img
              src={APP_LOGO_URL}
              alt="Meloo"
              style={{
                width: 30,
                height: 30,
                borderRadius: 8,
                flexShrink: 0,
                display: 'block',
              }}
            />
            <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--c-fg)' }}>Meloo</span>
            <span style={{
              position: 'relative',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              overflow: 'hidden',
              fontSize: 12,
              fontWeight: 700,
              color: 'rgba(255, 255, 255, 0.92)',
              lineHeight: 1,
              padding: '7px 12px',
              border: '2px solid rgba(60, 69, 91, 0.92)',
              borderRadius: 999,
              background: 'linear-gradient(180deg, #05070d 0%, #090b12 100%)',
              boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 0 0 1px rgba(255, 255, 255, 0.03), 0 10px 22px rgba(8, 12, 22, 0.18)',
              backdropFilter: 'blur(12px) saturate(135%)',
            }}>
              <span
                aria-hidden="true"
                style={{
                  color: '#ffd86b',
                  fontSize: 13,
                  lineHeight: 1,
                  textShadow: '0 0 10px rgba(255, 216, 107, 0.45)',
                }}
              >✦</span>
              {t('app.tagline')}
              <span
                aria-hidden="true"
                style={{
                  color: 'rgba(255, 255, 255, 0.9)',
                  fontSize: 12,
                  lineHeight: 1,
                  transform: 'translateY(-1px)',
                }}
              >↗</span>
              {/* Aceternity-style bottom light */}
              <span
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: 26,
                  right: 26,
                  bottom: 0,
                  height: 1,
                  background: 'linear-gradient(90deg, transparent, rgba(56, 189, 248, 0.24), rgba(56, 189, 248, 0.96), rgba(34, 211, 238, 0.72), transparent)',
                  boxShadow: '0 0 12px rgba(34, 211, 238, 0.82), 0 -2px 12px rgba(56, 189, 248, 0.22)',
                }}
              />
            </span>
          </div>

          {/* Right actions */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <LanguagePicker locale={locale} setLocale={setLocale} />
            <ThemePicker mode={themeMode} setMode={setThemeMode} />
          </div>
        </div>
      </header>

      {/* ── Three-column main ───────────────────────────────────────── */}
      <main style={{
        flex: 1, minHeight: 0,
        maxWidth: 1500, width: '100%', margin: '0 auto', padding: '0 20px',
        display: 'grid',
        gridTemplateColumns: '380px minmax(0, 1fr) 380px',
        gap: 16,
        alignItems: 'stretch',
      }}>
        {/* FILE TREE column */}
        <div style={{
          overflow: 'hidden',
          display: 'flex', flexDirection: 'column', gap: 14,
          paddingTop: 20, paddingBottom: 24,
        }}>
          <div style={{ flexShrink: 0 }}>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: 'var(--c-fg)' }}>{t('section.localFiles')}</h2>
            <p style={{ margin: '5px 0 0', fontSize: 13, color: 'var(--c-fg-muted)' }}>
              {t('section.localFilesDesc')}
            </p>
          </div>
          <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
            <FileTree
              dirHandle={dirHandle}
              files={files}
              folders={folders}
              activeFile={currentFile}
              permState={permState}
              isLoading={fileTreeLoading}
              error={fileTreeError}
              onBind={() => void bindDirectory()}
              onUnbind={() => void unbindDirectory()}
              onOpenFile={handleOpenFile}
              onOpenCreateDialog={(parentPath) => setCreateDialogParentPath(parentPath)}
              onCreateFolder={(name, parentPath) => createFolder(name, parentPath)}
              onDeleteFile={(entry) => void deleteFile(entry)}
              onRenameFile={(entry, newName) => void renameFile(entry, newName)}
              onDeleteFolder={(path) => void deleteFolder(path)}
              onRenameFolder={(path, newName) => void renameFolder(path, newName)}
              onRequestPermission={() => void requestPermission()}
            />
          </div>
        </div>

        {/* MIDDLE: content editing */}
        <div style={{
          overflow: 'hidden',
          display: 'flex', flexDirection: 'column', gap: 18,
          paddingTop: 20, paddingBottom: 24,
          minHeight: 0,
        }}>
          <div style={{ flexShrink: 0 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: 'var(--c-fg)' }}>{t('section.content')}</h2>
              <p style={{ margin: '5px 0 0', fontSize: 13, color: 'var(--c-fg-muted)' }}>
                {t('section.contentDesc')}
              </p>
            </div>
          </div>

          <ContentEditor
            contentType={EDITOR_CONTENT_TYPE} title={title} onTitleChange={handleEditorTitleChange}
            content={content} onContentChange={handleEditorContentChange}
            onRegisterInsertContentHandler={(handler) => {
              insertEditorContentRef.current = handler;
            }}
            activeFileName={currentFile?.name}
            fileSyncState={activeFile ? fileSyncState : 'idle'}
            bodyScrollClassName={editorScroll.scrollbarClassName}
            onBodyScroll={editorScroll.handleScroll}
            stagedReview={stagedContentReview?.approval ?? null}
            stagedReviewMatchesContext={stagedReviewMatchesContext}
            onAcceptStagedReview={(nextTitle, nextContent) => {
              void handleAcceptStagedReview(nextTitle, nextContent);
            }}
            onRejectStagedReview={handleRejectStagedReview}
            onOpenStagedReviewSource={() => {
              if (!stagedContentReview) return;
              void openApprovalSourceIfNeeded(stagedContentReview.approval);
            }}
            coverImageDataUrl={coverImageDataUrl} onCoverImageChange={setCoverImageDataUrl}
            imageDataUrls={imageDataUrls} onImagesChange={setImageDataUrls}
            audioDataUrl={audioDataUrl} onAudioChange={setAudioDataUrl}
          />

          {/* Auto-publish row */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            background: 'var(--c-panel)', border: '1px solid var(--c-border)',
            borderRadius: 12, padding: '14px 18px',
            flexShrink: 0,
          }}>
            <div>
              <div style={{ fontSize: 14, fontWeight: 500, color: 'var(--c-fg)' }}>{t('autoPublish.title')}</div>
              <div style={{ fontSize: 12, color: 'var(--c-fg-muted)', marginTop: 3 }}>
                {t('autoPublish.desc')}
              </div>
            </div>
            <button
              onClick={() => setAutoPublish(!autoPublish)}
              style={{
                position: 'relative', width: 44, height: 24,
                borderRadius: 12, flexShrink: 0, border: 'none', cursor: 'pointer',
                background: autoPublish ? 'var(--c-fg)' : 'var(--c-elevated)',
                outline: `1.5px solid ${autoPublish ? 'var(--c-fg)' : 'var(--c-border)'}`,
                transition: 'background .2s, outline-color .2s',
              }}
            >
              <span style={{
                position: 'absolute', top: 3, left: 3, width: 18, height: 18,
                borderRadius: '50%', background: '#fff',
                boxShadow: '0 1px 4px rgba(0,0,0,.3)',
                transition: 'transform .2s',
                transform: autoPublish ? 'translateX(20px)' : 'translateX(0)',
              }} />
            </button>
          </div>
        </div>

        {/* RIGHT: platform selection */}
        <div style={{
          overflow: 'hidden',
          display: 'flex', flexDirection: 'column', gap: 14,
          paddingTop: 20, paddingBottom: 24,
        }}>
          <div style={{ flexShrink: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: 'var(--c-fg)' }}>{t('section.targets')}</h2>
              <button
                onClick={refreshLogin}
                style={{
                  display: 'flex', alignItems: 'center', gap: 6,
                  fontSize: 13, color: 'var(--c-fg-muted)',
                  background: 'var(--c-elevated)', border: '1px solid var(--c-border)',
                  borderRadius: 8, padding: '6px 12px', cursor: 'pointer',
                }}
              >
                <RefreshIcon />
                {t('action.refreshStatus')}
              </button>
            </div>
            <p style={{ margin: '5px 0 0', fontSize: 13, color: 'var(--c-fg-muted)' }}>
              {t('section.targetsDesc')}
            </p>
          </div>

          {/* Platform card — fixed height, internal scroll */}
          <div style={{
            flex: 1, minHeight: 0,
            background: 'var(--c-panel)', border: '1px solid var(--c-border)',
            borderRadius: 12, overflow: 'hidden',
            display: 'flex', flexDirection: 'column',
          }}>
            <div
              className={platformScroll.scrollbarClassName}
              onScroll={platformScroll.handleScroll}
              style={{ flex: 1, overflowY: 'auto', padding: 16, scrollbarGutter: 'stable' }}
            >
              <PlatformGrid
                selected={selectedPlatforms}
                onChange={setSelectedPlatforms} loginStatuses={loginStatuses}
                userProfiles={userProfiles}
                selectedTargets={selectedTargets}
                onTargetChange={(platformId, target) => {
                  setSelectedTargets((prev) => {
                    if (!target) {
                      const next = { ...prev };
                      delete next[platformId];
                      return next;
                    }
                    return { ...prev, [platformId]: target };
                  });
                }}
                targetOptions={targetOptions}
                loadingTargets={loadingTargets}
              />

              {selectedPlatforms.length > 0 && (
                <VariantStatusBar
                  variants={variants}
                  isGenerating={isGenerating}
                />
              )}
            </div>
          </div>

          {/* Sync status + button — always visible outside the card */}
          {statuses.size > 0 && <SyncStatus statuses={statuses} />}

          <button
            onClick={() => {
              void handleSync();
            }}
            disabled={syncButtonDisabled}
            style={{
              flexShrink: 0, width: '100%', padding: '13px 0', borderRadius: 10,
              fontSize: 14, fontWeight: 600,
              border: syncButtonDisabled ? '1px solid var(--c-border)' : 'none',
              cursor: syncButtonDisabled ? 'not-allowed' : 'pointer',
              transition: 'opacity .15s, box-shadow .15s, border-color .15s, background .15s',
              ...(syncButtonDisabled
                ? {
                    background: 'var(--c-panel)',
                    color: 'var(--c-fg-subtle)',
                  }
                : {
                    background: 'var(--c-fg)',
                    color: 'var(--c-surface)',
                    boxShadow: '0 4px 14px var(--c-shadow-sm)',
                  }),
            }}
          >
            {syncButtonLabel}
          </button>

          {canSync && !syncing && (
            <p style={{ flexShrink: 0, textAlign: 'center', fontSize: 12, color: 'var(--c-fg-subtle)', margin: 0 }}>
              {autoPublish ? t('hint.autoPublishOn') : t('hint.autoPublishOff')}
            </p>
          )}

          {!canSync && !syncing && (
            <p style={{ flexShrink: 0, textAlign: 'center', fontSize: 12, color: 'var(--c-fg-subtle)', margin: 0 }}>
              {content.trim().length === 0
                ? t('hint.enterContentFirst')
                : selectedPlatforms.length === 0
                  ? t('hint.selectPlatformFirst')
                  : missingRequiredTargets.length > 0
                    ? t('hint.selectTargetFirst')
                    : t('hint.cannotSyncYet')}
            </p>
          )}
        </div>

      </main>
      </div>

      <CreateContentModal
        open={createDialogParentPath !== null}
        folderLabel={createDialogFolderLabel}
        onClose={() => setCreateDialogParentPath(null)}
        onCreateFile={handleCreateDialogFile}
        importer={(
          <ArticleImporter
            variant="embedded"
            onImport={async (importedTitle, importedContent) => {
              const parentPath = createDialogParentPath ?? '';
              await handleImportArticle(importedTitle, importedContent, parentPath);
              setCreateDialogParentPath(null);
            }}
          />
        )}
      />

      <AIWorkspaceShell
        state={aiState}
        actions={aiActions}
        renderMarkdown={renderMarkdown}
        appContext={appContext}
      />

      {/* Distribution Gallery Modal */}
      <DistributionGallery
        isOpen={galleryOpen}
        onClose={() => setGalleryOpen(false)}
        variants={variants}
        selectedPlatformIds={selectedPlatforms}
        contentType={EDITOR_CONTENT_TYPE}
        autoPublish={autoPublish}
        audioDataUrl={audioDataUrl}
        onConfirm={(payloads) => {
          // 构建 AdaptedSyncJob 并执行
          const adaptedJob = {
            id: crypto.randomUUID(),
            sourceDraftId: 'current-draft',
            sourceVersion,
            platformPayloads: payloads,
            autoPublish,
          };
          void startSyncAdapted(adaptedJob);
          void clearDraft();
          setGalleryOpen(false);
        }}
        onRegenerateVariant={(platformId) => {
          triggerRegenerate([platformId]);
        }}
        onSkipVariant={(platformId) => {
          skipVariant(platformId);
        }}
        onUnskipVariant={(platformId) => {
          unskipVariant(platformId);
        }}
        onLockVariant={(platformId) => {
          lockVariant(platformId);
        }}
        onUnlockVariant={(platformId) => {
          unlockVariant(platformId);
        }}
        onUpdateVariant={(platformId, updates) => {
          updateVariant(platformId, updates);
        }}
      />
    </div>
  );
};
