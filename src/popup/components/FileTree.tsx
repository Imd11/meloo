import React, { useState, useRef, useEffect } from 'react';
import type { FileEntry, PermissionState } from '../hooks/useFileTree';

interface FileTreeProps {
  dirHandle: FileSystemDirectoryHandle | null;
  files: FileEntry[];
  activeFile: FileEntry | null;
  permState: PermissionState;
  isLoading: boolean;
  error: string | null;
  onBind: () => void;
  onUnbind: () => void;
  onOpenFile: (entry: FileEntry) => void;
  onCreateFile: (name: string) => Promise<boolean> | boolean;
  onDeleteFile: (entry: FileEntry) => void;
  onRenameFile: (entry: FileEntry, newName: string) => void;
  onRequestPermission: () => void;
}

interface FileItemProps {
  entry: FileEntry;
  isActive: boolean;
  onOpen: () => void;
  onDelete: () => void;
  onRename: (newName: string) => void;
}

const FileItem: React.FC<FileItemProps> = ({ entry, isActive, onOpen, onDelete, onRename }) => {
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const fileName = entry.name.replace(/\.md$/, '');
  const displayName = entry.parsedTitle?.trim() || fileName;

  useEffect(() => {
    if (isRenaming && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [isRenaming]);

  const startRename = () => {
    setMenuOpen(false);
    setRenameValue(fileName);
    setIsRenaming(true);
  };

  const commitRename = (nextValue = renameValue) => {
    const trimmed = nextValue.trim();
    if (trimmed && trimmed !== fileName) onRename(trimmed);
    setIsRenaming(false);
  };

  if (isRenaming) {
    return (
      <div style={{ padding: '3px 8px' }}>
        <input
          ref={renameInputRef}
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitRename((e.target as HTMLInputElement).value);
            if (e.key === 'Escape') setIsRenaming(false);
          }}
          onBlur={(e) => commitRename(e.currentTarget.value)}
          style={{
            width: '100%', fontSize: 12, padding: '4px 8px',
            border: '1px solid var(--c-accent)',
            borderRadius: 6, outline: 'none',
            background: 'var(--c-surface)', color: 'var(--c-fg)',
            boxSizing: 'border-box',
          }}
        />
      </div>
    );
  }

  if (confirmDelete) {
    return (
      <div style={{
        padding: '6px 10px', display: 'flex', alignItems: 'center', gap: 6,
        background: 'var(--c-elevated)', borderRadius: 8, margin: '2px 4px',
      }}>
        <span style={{ flex: 1, fontSize: 11, color: 'var(--c-fg-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          删除「{displayName}」?
        </span>
        <button
          onClick={(e) => { e.stopPropagation(); onDelete(); }}
          style={{
            fontSize: 11, padding: '2px 8px', flexShrink: 0,
            background: 'var(--c-accent)', color: '#fff',
            border: 'none', borderRadius: 5, cursor: 'pointer',
          }}
        >是</button>
        <button
          onClick={(e) => { e.stopPropagation(); setConfirmDelete(false); }}
          style={{
            fontSize: 11, padding: '2px 8px', flexShrink: 0,
            background: 'var(--c-elevated)', color: 'var(--c-fg-muted)',
            border: '1px solid var(--c-border)', borderRadius: 5, cursor: 'pointer',
          }}
        >否</button>
      </div>
    );
  }

  return (
    <div
      onClick={onOpen}
      className="ft-item-row"
      style={{
        display: 'flex', alignItems: 'center', gap: 6,
        padding: '6px 10px', cursor: 'pointer',
        borderRadius: 8, margin: '1px 4px',
        borderLeft: isActive ? '2px solid var(--c-accent)' : '2px solid transparent',
        background: isActive ? 'var(--c-elevated)' : 'transparent',
        transition: 'background .1s',
        position: 'relative',
      }}
    >
      {/* file icon */}
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
        style={{ flexShrink: 0, color: isActive ? 'var(--c-accent)' : 'var(--c-fg-subtle)' }}>
        <path d="M9 2H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V6L9 2z"/>
        <polyline points="9 2 9 6 13 6"/>
      </svg>

      <span
        title={displayName}
        style={{
          flex: 1, fontSize: 12.5, lineHeight: '1.4',
          color: isActive ? 'var(--c-accent)' : 'var(--c-fg)',
          fontWeight: isActive ? 500 : 400,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}
      >
        {displayName}
      </span>

      <button
        className="ft-menu-btn"
        onClick={(e) => { e.stopPropagation(); setMenuOpen((v) => !v); }}
        title="更多操作"
        style={{
          background: 'none', border: 'none', cursor: 'pointer',
          color: 'var(--c-fg-muted)', padding: '1px 3px', borderRadius: 4,
          fontSize: 13, lineHeight: 1, flexShrink: 0,
          opacity: menuOpen ? 1 : undefined,
        }}
      >
        •••
      </button>

      {menuOpen && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute', right: 4, top: 'calc(100% + 4px)', zIndex: 200,
            background: 'var(--c-surface)', border: '1px solid var(--c-border)',
            borderRadius: 10, padding: 4, minWidth: 110,
            boxShadow: '0 8px 24px var(--c-shadow-sm)',
          }}
        >
          {[
            { label: '重命名', action: startRename, color: 'var(--c-fg)' },
            { label: '删除', action: () => { setMenuOpen(false); setConfirmDelete(true); }, color: '#ef4444' },
          ].map(({ label, action, color }) => (
            <button
              key={label}
              onClick={action}
              style={{
                display: 'block', width: '100%', padding: '7px 12px',
                fontSize: 12.5, textAlign: 'left', background: 'none',
                border: 'none', cursor: 'pointer', color, borderRadius: 7,
                transition: 'background .1s',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--c-elevated)')}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'none')}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

// ── Icon helpers ──────────────────────────────────────────────────────────

const PlusIcon = () => (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <line x1="8" y1="2" x2="8" y2="14"/><line x1="2" y1="8" x2="14" y2="8"/>
  </svg>
);

const UnlinkIcon = () => (
  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <line x1="3" y1="3" x2="13" y2="13"/><line x1="13" y1="3" x2="3" y2="13"/>
  </svg>
);

// ── Main component ─────────────────────────────────────────────────────────

export const FileTree: React.FC<FileTreeProps> = ({
  dirHandle, files, activeFile, permState,
  isLoading, error,
  onBind, onUnbind, onOpenFile, onCreateFile, onDeleteFile, onRenameFile, onRequestPermission,
}) => {
  const [isCreating, setIsCreating] = useState(false);
  const [newFileName, setNewFileName] = useState('');
  const [isCreatingFile, setIsCreatingFile] = useState(false);
  const [createFeedback, setCreateFeedback] = useState<string | null>(null);
  const createInputRef = useRef<HTMLInputElement>(null);
  const createFeedbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (isCreating && createInputRef.current) createInputRef.current.focus();
  }, [isCreating]);

  useEffect(() => {
    return () => {
      if (createFeedbackTimerRef.current !== null) {
        window.clearTimeout(createFeedbackTimerRef.current);
      }
    };
  }, []);

  const resetCreateFeedback = (message: string) => {
    setCreateFeedback(message);
    if (createFeedbackTimerRef.current !== null) {
      window.clearTimeout(createFeedbackTimerRef.current);
    }
    createFeedbackTimerRef.current = window.setTimeout(() => {
      setCreateFeedback(null);
      createFeedbackTimerRef.current = null;
    }, 2200);
  };

  const commitCreate = async () => {
    const name = newFileName.trim();
    if (!name || isCreatingFile) return;

    setIsCreatingFile(true);
    const ok = await onCreateFile(name);
    setIsCreatingFile(false);

    if (!ok) return;

    setIsCreating(false);
    setNewFileName('');
    resetCreateFeedback(`已创建 ${name.endsWith('.md') ? name : `${name}.md`}`);
  };

  const isBound = dirHandle !== null && permState === 'granted';
  const needsPermission = dirHandle !== null && permState === 'prompt';
  const folderName = dirHandle?.name ?? '';

  return (
    <>
      <style>{`
        .ft-item-row .ft-menu-btn { opacity: 0; }
        .ft-item-row:hover .ft-menu-btn { opacity: 1; }
        .ft-item-row:not([data-active]) { }
        .ft-item-row:hover { background: var(--c-elevated) !important; }
      `}</style>

      {/* Card wrapper — matches the style of other panels */}
      <div style={{
        background: 'var(--c-surface)',
        border: '1px solid var(--c-border)',
        borderRadius: 12,
        overflow: 'hidden',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
      }}>

        {/* ── Card header ─────────────────────────────────────────────── */}
        <div style={{
          padding: '12px 14px',
          borderBottom: '1px solid var(--c-border)',
          display: 'flex', alignItems: 'center', gap: 8,
          flexShrink: 0,
        }}>
          {/* Folder icon */}
          <svg width="15" height="15" viewBox="0 0 20 20" fill="var(--c-accent)" style={{ flexShrink: 0 }}>
            <path d="M2 6a2 2 0 012-2h4l2 2h6a2 2 0 012 2v7a2 2 0 01-2 2H4a2 2 0 01-2-2V6z"/>
          </svg>

          <span style={{
            flex: 1, fontSize: 13, fontWeight: 600, color: 'var(--c-fg)',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {isBound ? folderName : '未绑定'}
          </span>

          {isBound && (
            <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
              <button
                onClick={() => {
                  setCreateFeedback(null);
                  setIsCreating(true);
                }}
                title="新建文件"
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  width: 26, height: 26, borderRadius: 7,
                  background: 'none', border: 'none', cursor: 'pointer',
                  color: 'var(--c-fg-muted)', transition: 'background .1s, color .1s',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'var(--c-elevated)';
                  e.currentTarget.style.color = 'var(--c-accent)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'none';
                  e.currentTarget.style.color = 'var(--c-fg-muted)';
                }}
              >
                <PlusIcon />
              </button>
              <button
                onClick={onUnbind}
                title="解除绑定"
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  width: 26, height: 26, borderRadius: 7,
                  background: 'none', border: 'none', cursor: 'pointer',
                  color: 'var(--c-fg-subtle)', transition: 'background .1s, color .1s',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'var(--c-elevated)';
                  e.currentTarget.style.color = 'var(--c-fg-muted)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'none';
                  e.currentTarget.style.color = 'var(--c-fg-subtle)';
                }}
              >
                <UnlinkIcon />
              </button>
            </div>
          )}
        </div>

        {/* ── Card body ───────────────────────────────────────────────── */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '6px 0', scrollbarGutter: 'stable' }}>
          {error && (
            <div style={{
              margin: '4px 10px', padding: '8px 10px',
              background: 'rgba(239,68,68,0.08)', borderRadius: 8,
              fontSize: 11.5, color: '#ef4444', lineHeight: 1.5,
            }}>
              {error}
            </div>
          )}

          {/* State A: Not bound */}
          {!dirHandle && (
            <div style={{
              display: 'flex', flexDirection: 'column', alignItems: 'center',
              padding: '32px 20px', gap: 12, textAlign: 'center',
            }}>
              <div style={{
                width: 48, height: 48, borderRadius: 14,
                background: 'var(--c-elevated)',
                border: '1px solid var(--c-border)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--c-fg-muted)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
                </svg>
              </div>
              <div>
                <p style={{ margin: '0 0 4px', fontSize: 13, fontWeight: 600, color: 'var(--c-fg)' }}>绑定本地文件夹</p>
                <p style={{ margin: 0, fontSize: 12, color: 'var(--c-fg-muted)', lineHeight: 1.6 }}>
                  选择含 .md 文件的目录<br/>即可实现双向同步
                </p>
              </div>
              <button
                onClick={onBind}
                style={{
                  marginTop: 4, padding: '8px 20px',
                  fontSize: 13, fontWeight: 500, cursor: 'pointer',
                  background: 'linear-gradient(135deg, var(--c-accent) 0%, var(--c-accent-hover) 100%)',
                  color: '#fff', border: 'none', borderRadius: 8,
                  boxShadow: '0 2px 8px var(--c-success-glow)',
                }}
              >
                选择文件夹
              </button>
            </div>
          )}

          {/* State B: Needs re-authorization */}
          {needsPermission && (
            <div style={{
              display: 'flex', flexDirection: 'column', alignItems: 'center',
              padding: '32px 20px', gap: 12, textAlign: 'center',
            }}>
              <div style={{
                width: 48, height: 48, borderRadius: 14,
                background: 'rgba(234,179,8,0.1)',
                border: '1px solid rgba(234,179,8,0.2)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 22,
              }}>🔒</div>
              <div>
                <p style={{ margin: '0 0 4px', fontSize: 13, fontWeight: 600, color: 'var(--c-fg)' }}>需要重新授权</p>
                <p style={{ margin: 0, fontSize: 12, color: 'var(--c-fg-muted)', lineHeight: 1.6 }}>
                  「{folderName}」<br/>需要重新获取访问权限
                </p>
              </div>
              <button
                onClick={onRequestPermission}
                style={{
                  marginTop: 4, padding: '8px 20px',
                  fontSize: 13, fontWeight: 500, cursor: 'pointer',
                  background: 'linear-gradient(135deg, var(--c-accent) 0%, var(--c-accent-hover) 100%)',
                  color: '#fff', border: 'none', borderRadius: 8,
                  boxShadow: '0 2px 8px var(--c-success-glow)',
                }}
              >
                重新授权
              </button>
              <button
                onClick={onUnbind}
                style={{
                  padding: '4px 10px', fontSize: 12,
                  color: 'var(--c-fg-subtle)', background: 'none',
                  border: 'none', cursor: 'pointer', borderRadius: 6,
                }}
              >
                解除绑定
              </button>
            </div>
          )}

          {/* State C: Bound & granted */}
          {isBound && (
            <>
              {/* New file input */}
              {isCreating && (
                <div style={{ padding: '4px 10px 6px' }}>
                  <div
                    style={{
                      padding: 10,
                      borderRadius: 10,
                      background: 'color-mix(in srgb, var(--c-elevated) 72%, transparent)',
                      border: '1px solid var(--c-border)',
                    }}
                  >
                    <input
                      ref={createInputRef}
                      value={newFileName}
                      onChange={(e) => setNewFileName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void commitCreate();
                        if (e.key === 'Escape') {
                          setIsCreating(false);
                          setNewFileName('');
                        }
                      }}
                      placeholder="文件名（无需 .md）"
                      style={{
                        width: '100%', fontSize: 12, padding: '7px 10px',
                        border: '1px solid var(--c-accent)',
                        borderRadius: 7, outline: 'none',
                        background: 'var(--c-surface)', color: 'var(--c-fg)',
                        boxSizing: 'border-box',
                      }}
                    />
                    <div
                      style={{
                        marginTop: 8,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                      }}
                    >
                      <span style={{ fontSize: 11, color: 'var(--c-fg-subtle)' }}>
                        回车创建，Esc 取消
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <button
                          type="button"
                          onClick={() => {
                            setIsCreating(false);
                            setNewFileName('');
                          }}
                          style={{
                            padding: '5px 10px',
                            fontSize: 11.5,
                            color: 'var(--c-fg-muted)',
                            background: 'transparent',
                            border: '1px solid var(--c-border)',
                            borderRadius: 7,
                            cursor: 'pointer',
                          }}
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          disabled={!newFileName.trim() || isCreatingFile}
                          onClick={() => void commitCreate()}
                          style={{
                            padding: '5px 10px',
                            fontSize: 11.5,
                            color: '#fff',
                            background: isCreatingFile ? 'var(--c-fg-subtle)' : 'var(--c-accent)',
                            border: 'none',
                            borderRadius: 7,
                            cursor: !newFileName.trim() || isCreatingFile ? 'default' : 'pointer',
                            opacity: !newFileName.trim() ? 0.6 : 1,
                          }}
                        >
                          {isCreatingFile ? '创建中...' : '创建'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {createFeedback && !isCreating && (
                <div
                  style={{
                    margin: '0 10px 6px',
                    padding: '8px 10px',
                    borderRadius: 8,
                    fontSize: 11.5,
                    color: 'var(--c-accent-fg)',
                    background: 'var(--c-accent-muted)',
                  }}
                >
                  {createFeedback}
                </div>
              )}

              {isLoading && (
                <p style={{ padding: '16px', textAlign: 'center', fontSize: 12, color: 'var(--c-fg-subtle)', margin: 0 }}>
                  加载中…
                </p>
              )}

              {!isLoading && files.length === 0 && !isCreating && (
                <div style={{ padding: '24px 20px', textAlign: 'center' }}>
                  <p style={{ margin: 0, fontSize: 12, color: 'var(--c-fg-subtle)', lineHeight: 1.6 }}>
                    文件夹中暂无 .md 文件
                  </p>
                </div>
              )}

              {files.map((entry) => (
                <FileItem
                  key={entry.name}
                  entry={entry}
                  isActive={activeFile?.name === entry.name}
                  onOpen={() => onOpenFile(entry)}
                  onDelete={() => onDeleteFile(entry)}
                  onRename={(newName) => onRenameFile(entry, newName)}
                />
              ))}
            </>
          )}
        </div>

        {/* ── Footer: working path ────────────────────────────────────── */}
        {isBound && (
          <div style={{
            padding: '8px 14px',
            borderTop: '1px solid var(--c-border)',
            flexShrink: 0,
            display: 'flex', alignItems: 'center', gap: 6,
          }}>
            <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="var(--c-fg-subtle)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
              <path d="M2 6a2 2 0 012-2h3l2 2h5a2 2 0 012 2v5a2 2 0 01-2 2H4a2 2 0 01-2-2V6z"/>
            </svg>
            <span style={{
              fontSize: 11, color: 'var(--c-fg-subtle)',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              fontFamily: 'monospace',
            }}
              title={folderName}
            >
              ~/{folderName}
            </span>
          </div>
        )}
      </div>
    </>
  );
};
