import React, { useState, useRef, useEffect } from 'react';
import type { FileEntry, PermissionState } from '../hooks/useFileTree';
import { useAutoHideScrollbar } from '../hooks/useAutoHideScrollbar';
import { useI18n } from '../i18n';

interface FileTreeProps {
  dirHandle: FileSystemDirectoryHandle | null;
  files: FileEntry[];
  folders: string[];
  activeFile: FileEntry | null;
  permState: PermissionState;
  isLoading: boolean;
  error: string | null;
  onBind: () => void;
  onUnbind: () => void;
  onOpenFile: (entry: FileEntry) => void;
  onCreateFile: (name: string, parentPath?: string) => Promise<boolean> | boolean;
  onCreateFolder: (name: string, parentPath?: string) => Promise<string | null> | string | null;
  onDeleteFile: (entry: FileEntry) => void;
  onRenameFile: (entry: FileEntry, newName: string) => void;
  onDeleteFolder: (path: string) => void;
  onRenameFolder: (path: string, newName: string) => void;
  onRequestPermission: () => void;
}

interface FileItemProps {
  entry: FileEntry;
  isActive: boolean;
  depth: number;
  onOpen: () => void;
  onDelete: () => void;
  onRename: (newName: string) => void;
}

interface FolderNode {
  kind: 'folder';
  name: string;
  path: string;
  children: TreeNode[];
}

interface FileNode {
  kind: 'file';
  path: string;
  entry: FileEntry;
}

type TreeNode = FolderNode | FileNode;

const selectedRowBackground = 'color-mix(in srgb, var(--c-elevated) 84%, var(--c-surface) 16%)';
const selectedRowHoverBackground = 'color-mix(in srgb, var(--c-elevated) 88%, var(--c-surface) 12%)';

const buildTree = (files: FileEntry[], folders: string[]): TreeNode[] => {
  const root: FolderNode = { kind: 'folder', name: '', path: '', children: [] };
  const ensureFolder = (path: string) => {
    const segments = path.split('/').filter(Boolean);
    let current = root;

    segments.forEach((segment, index) => {
      const folderPath = segments.slice(0, index + 1).join('/');
      let next = current.children.find(
        (child): child is FolderNode => child.kind === 'folder' && child.path === folderPath
      );

      if (!next) {
        next = {
          kind: 'folder',
          name: segment,
          path: folderPath,
          children: [],
        };
        current.children.push(next);
      }

      current = next;
    });
  };

  folders.forEach(ensureFolder);

  files.forEach((entry) => {
    const segments = entry.name.split('/').filter(Boolean);
    let current = root;

    segments.forEach((segment, index) => {
      const path = segments.slice(0, index + 1).join('/');
      const isLeaf = index === segments.length - 1;

      if (isLeaf) {
        current.children.push({
          kind: 'file',
          path,
          entry,
        });
        return;
      }

      let next = current.children.find(
        (child): child is FolderNode => child.kind === 'folder' && child.path === path
      );

      if (!next) {
        next = {
          kind: 'folder',
          name: segment,
          path,
          children: [],
        };
        current.children.push(next);
      }

      current = next;
    });
  });

  const sortNodes = (nodes: TreeNode[]): TreeNode[] =>
    [...nodes]
      .sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
        const aName = a.kind === 'folder' ? a.name : a.entry.baseName;
        const bName = b.kind === 'folder' ? b.name : b.entry.baseName;
        return aName.localeCompare(bName);
      })
      .map((node) =>
        node.kind === 'folder'
          ? { ...node, children: sortNodes(node.children) }
          : node
      );

  return sortNodes(root.children);
};

const collectFolderPaths = (nodes: TreeNode[]): string[] =>
  nodes.flatMap((node) =>
    node.kind === 'folder' ? [node.path, ...collectFolderPaths(node.children)] : []
  );

const collectAncestorFolderPaths = (filePath: string): string[] => {
  const parts = filePath.split('/').filter(Boolean);
  const ancestors: string[] = [];

  for (let index = 0; index < parts.length - 1; index += 1) {
    ancestors.push(parts.slice(0, index + 1).join('/'));
  }

  return ancestors;
};

const FileItem: React.FC<FileItemProps> = ({ entry, isActive, depth, onOpen, onDelete, onRename }) => {
  const { t } = useI18n();
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const itemRef = useRef<HTMLDivElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const fileName = entry.baseName;
  const displayName = fileName;

  useEffect(() => {
    if (isRenaming && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [isRenaming]);

  useEffect(() => {
    if (!menuOpen && !confirmDelete) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!itemRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
        setConfirmDelete(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        setConfirmDelete(false);
      }
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [confirmDelete, menuOpen]);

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
            border: '1px solid var(--c-fg-muted)',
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
          {t('fileTree.deletePrompt', { name: displayName })}
        </span>
        <button
          onClick={(e) => { e.stopPropagation(); onDelete(); }}
          style={{
            fontSize: 11, padding: '2px 8px', flexShrink: 0,
            background: 'var(--c-fg)', color: 'var(--c-surface)',
            border: 'none', borderRadius: 5, cursor: 'pointer',
          }}
        >{t('fileTree.yes')}</button>
        <button
          onClick={(e) => { e.stopPropagation(); setConfirmDelete(false); }}
          style={{
            fontSize: 11, padding: '2px 8px', flexShrink: 0,
            background: 'var(--c-elevated)', color: 'var(--c-fg-muted)',
            border: '1px solid var(--c-border)', borderRadius: 5, cursor: 'pointer',
          }}
        >{t('fileTree.no')}</button>
      </div>
    );
  }

  return (
    <div
      ref={itemRef}
      onClick={onOpen}
      className="ft-item-row"
      data-selected={isActive ? 'true' : 'false'}
      style={{
        display: 'flex', alignItems: 'center', gap: 6,
        padding: '6px 10px', cursor: 'pointer',
        borderRadius: 8, margin: '1px 4px',
        paddingLeft: 10 + depth * 16,
        background: isActive ? selectedRowBackground : 'transparent',
        transition: 'background .12s ease',
        position: 'relative',
      }}
    >
      {/* file icon */}
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
        style={{ flexShrink: 0, color: isActive ? 'var(--c-fg-muted)' : 'var(--c-fg-subtle)' }}>
        <path d="M9 2H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V6L9 2z"/>
        <polyline points="9 2 9 6 13 6"/>
      </svg>

      <span
        title={displayName}
        style={{
          flex: 1, fontSize: 12.5, lineHeight: '1.4',
          color: 'var(--c-fg)',
          fontWeight: isActive ? 600 : 400,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}
      >
        {displayName}
      </span>

      <button
        className="ft-menu-btn"
        onClick={(e) => { e.stopPropagation(); setMenuOpen((v) => !v); }}
        title={t('fileTree.moreActions')}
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
            { label: t('fileTree.rename'), action: startRename, color: 'var(--c-fg)' },
            { label: t('fileTree.delete'), action: () => { setMenuOpen(false); setConfirmDelete(true); }, color: '#ef4444' },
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

interface FolderItemProps {
  name: string;
  path: string;
  depth: number;
  expanded: boolean;
  isSelected: boolean;
  onToggle: () => void;
  onSelect: () => void;
  onDelete: () => void;
  onRename: (newName: string) => void;
}

const FolderItem: React.FC<FolderItemProps> = ({
  name,
  path,
  depth,
  expanded,
  isSelected,
  onToggle,
  onSelect,
  onDelete,
  onRename,
}) => {
  const { t } = useI18n();
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const itemRef = useRef<HTMLDivElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isRenaming && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [isRenaming]);

  useEffect(() => {
    if (!menuOpen && !confirmDelete) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!itemRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
        setConfirmDelete(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        setConfirmDelete(false);
      }
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [confirmDelete, menuOpen]);

  const startRename = () => {
    setMenuOpen(false);
    setRenameValue(name);
    setIsRenaming(true);
  };

  const commitRename = (nextValue = renameValue) => {
    const trimmed = nextValue.trim();
    if (trimmed && trimmed !== name) onRename(trimmed);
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
            border: '1px solid var(--c-fg-muted)',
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
          {t('fileTree.deletePrompt', { name })}
        </span>
        <button
          onClick={(e) => { e.stopPropagation(); onDelete(); }}
          style={{
            fontSize: 11, padding: '2px 8px', flexShrink: 0,
            background: 'var(--c-fg)', color: 'var(--c-surface)',
            border: 'none', borderRadius: 5, cursor: 'pointer',
          }}
        >{t('fileTree.yes')}</button>
        <button
          onClick={(e) => { e.stopPropagation(); setConfirmDelete(false); }}
          style={{
            fontSize: 11, padding: '2px 8px', flexShrink: 0,
            background: 'var(--c-elevated)', color: 'var(--c-fg-muted)',
            border: '1px solid var(--c-border)', borderRadius: 5, cursor: 'pointer',
          }}
        >{t('fileTree.no')}</button>
      </div>
    );
  }

  return (
    <div
      ref={itemRef}
      className="ft-item-row"
      data-selected={isSelected ? 'true' : 'false'}
      style={{
        width: 'calc(100% - 8px)',
        margin: '1px 4px',
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        padding: '0 4px',
        borderRadius: 8,
        background: isSelected ? selectedRowBackground : 'transparent',
        transition: 'background .12s ease',
        position: 'relative',
      }}
      title={path}
    >
      <button
        type="button"
        onClick={onToggle}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 20,
          height: 28,
          flexShrink: 0,
          border: 'none',
          background: 'transparent',
          cursor: 'pointer',
          color: 'var(--c-fg-subtle)',
        }}
        aria-label={expanded ? 'Collapse folder' : 'Expand folder'}
      >
        <svg
          width="11"
          height="11"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{
            transform: expanded ? 'rotate(90deg)' : 'rotate(0deg)',
            transition: 'transform .12s ease',
          }}
        >
          <path d="m9 18 6-6-6-6" />
        </svg>
      </button>
      <button
        type="button"
        onClick={onSelect}
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 10px 6px 0',
          paddingLeft: depth * 16,
          border: 'none',
          background: 'transparent',
          color: 'var(--c-fg)',
          textAlign: 'left',
          cursor: 'pointer',
        }}
      >
        <svg width="13" height="13" viewBox="0 0 20 20" fill={isSelected ? 'var(--c-fg-muted)' : 'var(--c-fg-subtle)'} style={{ flexShrink: 0 }}>
          <path d="M2 6a2 2 0 012-2h4l2 2h6a2 2 0 012 2v7a2 2 0 01-2 2H4a2 2 0 01-2-2V6z"/>
        </svg>
        <span
          style={{
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            fontSize: 12.5,
            color: 'var(--c-fg)',
            fontWeight: isSelected ? 600 : 400,
          }}
        >
          {name}
        </span>
      </button>

      <button
        className="ft-menu-btn"
        onClick={(e) => { e.stopPropagation(); setMenuOpen((value) => !value); }}
        title={t('fileTree.moreActions')}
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
            { label: t('fileTree.rename'), action: startRename, color: 'var(--c-fg)' },
            { label: t('fileTree.delete'), action: () => { setMenuOpen(false); setConfirmDelete(true); }, color: '#ef4444' },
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

const NewFolderIcon = () => (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1.75 4.75A1.75 1.75 0 0 1 3.5 3h2.3l1.2 1.3h5a1.75 1.75 0 0 1 1.75 1.75v5.45A1.75 1.75 0 0 1 12 13.25H3.5A1.75 1.75 0 0 1 1.75 11.5z" />
    <path d="M8 6.25v4.5" />
    <path d="M5.75 8.5h4.5" />
  </svg>
);

const UnlinkIcon = () => (
  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <line x1="3" y1="3" x2="13" y2="13"/><line x1="13" y1="3" x2="3" y2="13"/>
  </svg>
);

// ── Main component ─────────────────────────────────────────────────────────

export const FileTree: React.FC<FileTreeProps> = ({
  dirHandle, files, folders, activeFile, permState,
  isLoading, error,
  onBind, onUnbind, onOpenFile, onCreateFile, onCreateFolder, onDeleteFile, onRenameFile, onDeleteFolder, onRenameFolder, onRequestPermission,
}) => {
  const { t } = useI18n();
  const fileListScroll = useAutoHideScrollbar();
  const [createMode, setCreateMode] = useState<'file' | 'folder' | null>(null);
  const [createName, setCreateName] = useState('');
  const [isCreatingItem, setIsCreatingItem] = useState(false);
  const [createFeedback, setCreateFeedback] = useState<string | null>(null);
  const createInputRef = useRef<HTMLInputElement>(null);
  const createFeedbackTimerRef = useRef<number | null>(null);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [selectedFolderPath, setSelectedFolderPath] = useState('');
  const tree = buildTree(files, folders);

  useEffect(() => {
    if (createMode && createInputRef.current) createInputRef.current.focus();
  }, [createMode]);

  useEffect(() => {
    return () => {
      if (createFeedbackTimerRef.current !== null) {
        window.clearTimeout(createFeedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const allFolderPaths = collectFolderPaths(tree);
    setExpandedFolders((prev) => {
      const validFolderPaths = new Set(allFolderPaths);
      const next = new Set(
        [...prev].filter((path) => validFolderPaths.has(path))
      );

      const activeAncestors = activeFile ? collectAncestorFolderPaths(activeFile.name) : [];
      activeAncestors.forEach((path) => {
        if (validFolderPaths.has(path)) {
          next.add(path);
        }
      });

      if (next.size !== prev.size) {
        return next;
      }

      for (const path of next) {
        if (!prev.has(path)) {
          return next;
        }
      }

      return prev;
    });
  }, [activeFile, tree]);

  useEffect(() => {
    const validFolders = new Set(folders);
    const nextSelected =
      selectedFolderPath && validFolders.has(selectedFolderPath)
        ? selectedFolderPath
        : activeFile?.parentPath ?? '';
    if (nextSelected !== selectedFolderPath) {
      setSelectedFolderPath(nextSelected);
    }
  }, [activeFile, folders, selectedFolderPath]);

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
    const name = createName.trim();
    if (!name || !createMode || isCreatingItem) return;

    setIsCreatingItem(true);
    if (createMode === 'file') {
      const ok = await onCreateFile(name, selectedFolderPath);
      setIsCreatingItem(false);
      if (!ok) return;
      setCreateMode(null);
      setCreateName('');
      resetCreateFeedback(t('fileTree.createdFile', { name: name.endsWith('.md') ? name : `${name}.md` }));
      return;
    }

    const folderPath = await onCreateFolder(name, selectedFolderPath);
    setIsCreatingItem(false);
    if (!folderPath) return;
    setCreateMode(null);
    setCreateName('');
    setSelectedFolderPath(folderPath);
    setExpandedFolders((prev) => new Set(prev).add(folderPath));
    resetCreateFeedback(t('fileTree.createdFolder', { name }));
  };

  const isBound = dirHandle !== null && permState === 'granted';
  const needsPermission = dirHandle !== null && permState === 'prompt';
  const folderName = dirHandle?.name ?? '';
  const currentFolderPath = selectedFolderPath || activeFile?.parentPath || '';
  const currentFolderLabel = currentFolderPath ? currentFolderPath.split('/').pop() ?? currentFolderPath : t('fileTree.root');
  const renderTreeNodes = (nodes: TreeNode[], depth = 0): React.ReactNode =>
    nodes.map((node) => {
      if (node.kind === 'folder') {
        const expanded = expandedFolders.has(node.path);
        return (
          <React.Fragment key={node.path}>
            <FolderItem
              name={node.name}
              path={node.path}
              depth={depth}
              expanded={expanded}
              isSelected={selectedFolderPath === node.path}
              onToggle={() =>
                setExpandedFolders((prev) => {
                  const next = new Set(prev);
                  if (next.has(node.path)) {
                    next.delete(node.path);
                  } else {
                    next.add(node.path);
                  }
                  return next;
                })
              }
              onSelect={() => {
                setSelectedFolderPath(node.path);
                setExpandedFolders((prev) => new Set(prev).add(node.path));
              }}
              onDelete={() => onDeleteFolder(node.path)}
              onRename={(newName) => onRenameFolder(node.path, newName)}
            />
            {expanded ? renderTreeNodes(node.children, depth + 1) : null}
          </React.Fragment>
        );
      }

      const entry = node.entry;
      return (
        <FileItem
          key={entry.name}
          entry={entry}
          depth={depth}
          isActive={activeFile?.name === entry.name}
          onOpen={() => onOpenFile(entry)}
          onDelete={() => onDeleteFile(entry)}
          onRename={(newName) => onRenameFile(entry, newName)}
        />
      );
    });

  return (
    <>
      <style>{`
        .ft-item-row .ft-menu-btn { opacity: 0; }
        .ft-item-row:hover .ft-menu-btn { opacity: 1; }
        .ft-item-row:hover {
          background: var(--c-elevated) !important;
        }
        .ft-item-row[data-selected="true"]:hover {
          background: ${selectedRowHoverBackground} !important;
        }
      `}</style>

      {/* Card wrapper — matches the style of other panels */}
      <div style={{
        background: 'var(--c-panel)',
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
          <svg width="15" height="15" viewBox="0 0 20 20" fill="var(--c-fg-subtle)" style={{ flexShrink: 0 }}>
            <path d="M2 6a2 2 0 012-2h4l2 2h6a2 2 0 012 2v7a2 2 0 01-2 2H4a2 2 0 01-2-2V6z"/>
          </svg>

          <span style={{
            flex: 1, fontSize: 13, fontWeight: 600, color: 'var(--c-fg)',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {isBound ? folderName : t('fileTree.unbound')}
          </span>

          {isBound && (
            <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
              <button
                onClick={() => {
                  setCreateFeedback(null);
                  setCreateMode('file');
                }}
                title={t('fileTree.newFile')}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  width: 26, height: 26, borderRadius: 7,
                  background: 'none', border: 'none', cursor: 'pointer',
                  color: 'var(--c-fg-muted)', transition: 'background .1s, color .1s',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'var(--c-elevated)';
                  e.currentTarget.style.color = 'var(--c-fg)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'none';
                  e.currentTarget.style.color = 'var(--c-fg-muted)';
                }}
              >
                <PlusIcon />
              </button>
              <button
                onClick={() => {
                  setCreateFeedback(null);
                  setCreateMode('folder');
                }}
                title={t('fileTree.newFolder')}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  width: 26, height: 26, borderRadius: 7,
                  background: 'none', border: 'none', cursor: 'pointer',
                  color: 'var(--c-fg-muted)', transition: 'background .1s, color .1s',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'var(--c-elevated)';
                  e.currentTarget.style.color = 'var(--c-fg)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'none';
                  e.currentTarget.style.color = 'var(--c-fg-muted)';
                }}
              >
                <NewFolderIcon />
              </button>
              <button
                onClick={onUnbind}
                title={t('fileTree.unbind')}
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
        <div
          className={fileListScroll.scrollbarClassName}
          onScroll={fileListScroll.handleScroll}
          style={{ flex: 1, overflowY: 'auto', padding: '6px 0', scrollbarGutter: 'stable' }}
        >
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
                <p style={{ margin: '0 0 4px', fontSize: 13, fontWeight: 600, color: 'var(--c-fg)' }}>{t('fileTree.bindFolder')}</p>
              </div>
              <button
                onClick={onBind}
                style={{
                  marginTop: 4, padding: '8px 20px',
                  fontSize: 13, fontWeight: 500, cursor: 'pointer',
                  background: 'var(--c-fg)',
                  color: 'var(--c-surface)', border: 'none', borderRadius: 8,
                  boxShadow: '0 2px 10px var(--c-shadow-sm)',
                }}
              >
                {t('fileTree.chooseFolder')}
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
                <p style={{ margin: '0 0 4px', fontSize: 13, fontWeight: 600, color: 'var(--c-fg)' }}>{t('fileTree.needReauthorize')}</p>
                <p style={{ margin: 0, fontSize: 12, color: 'var(--c-fg-muted)', lineHeight: 1.6 }}>
                  {t('fileTree.needReauthorizeDesc', { name: folderName })}
                </p>
              </div>
              <button
                onClick={onRequestPermission}
                style={{
                  marginTop: 4, padding: '8px 20px',
                  fontSize: 13, fontWeight: 500, cursor: 'pointer',
                  background: 'var(--c-fg)',
                  color: 'var(--c-surface)', border: 'none', borderRadius: 8,
                  boxShadow: '0 2px 10px var(--c-shadow-sm)',
                }}
              >
                {t('fileTree.reauthorize')}
              </button>
              <button
                onClick={onUnbind}
                style={{
                  padding: '4px 10px', fontSize: 12,
                  color: 'var(--c-fg-subtle)', background: 'none',
                  border: 'none', cursor: 'pointer', borderRadius: 6,
                }}
              >
                {t('fileTree.unbind')}
              </button>
            </div>
          )}

          {/* State C: Bound & granted */}
          {isBound && (
            <>
              {/* New file input */}
              {createMode && (
                <div style={{ padding: '4px 10px 6px' }}>
                  <div
                    style={{
                      padding: 10,
                      borderRadius: 10,
                      background: 'color-mix(in srgb, var(--c-elevated) 72%, transparent)',
                      border: '1px solid var(--c-border)',
                    }}
                  >
                    <div style={{ marginBottom: 8, fontSize: 11.5, color: 'var(--c-fg-subtle)' }}>
                      {t('fileTree.currentDir', { name: currentFolderLabel })}
                    </div>
                    <input
                      ref={createInputRef}
                      value={createName}
                      onChange={(e) => setCreateName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void commitCreate();
                        if (e.key === 'Escape') {
                          setCreateMode(null);
                          setCreateName('');
                        }
                      }}
                      placeholder={createMode === 'file' ? t('fileTree.fileNamePlaceholder') : t('fileTree.folderNamePlaceholder')}
                      style={{
                        width: '100%', fontSize: 12, padding: '7px 10px',
                        border: '1px solid var(--c-fg-muted)',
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
                        {t('fileTree.createHint')}
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <button
                          type="button"
                          onClick={() => {
                            setCreateMode(null);
                            setCreateName('');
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
                          {t('fileTree.cancel')}
                        </button>
                        <button
                          type="button"
                          disabled={!createName.trim() || isCreatingItem}
                          onClick={() => void commitCreate()}
                          style={{
                            padding: '5px 10px',
                            fontSize: 11.5,
                            color: 'var(--c-surface)',
                            background: isCreatingItem ? 'var(--c-fg-subtle)' : 'var(--c-fg)',
                            border: 'none',
                            borderRadius: 7,
                            cursor: !createName.trim() || isCreatingItem ? 'default' : 'pointer',
                            opacity: !createName.trim() ? 0.6 : 1,
                          }}
                        >
                          {isCreatingItem ? t('fileTree.creating') : createMode === 'file' ? t('fileTree.createFile') : t('fileTree.createFolder')}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {createFeedback && !createMode && (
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
                  {t('fileTree.loading')}
                </p>
              )}

              {!isLoading && files.length === 0 && folders.length === 0 && !createMode && (
                <div style={{ padding: '24px 20px', textAlign: 'center' }}>
                  <p style={{ margin: 0, fontSize: 12, color: 'var(--c-fg-subtle)', lineHeight: 1.6 }}>
                    {t('fileTree.empty')}
                  </p>
                </div>
              )}

              {renderTreeNodes(tree)}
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
            <button
              type="button"
              onClick={() => setSelectedFolderPath('')}
              style={{
                padding: 0,
                border: 'none',
                background: 'transparent',
                color: currentFolderPath ? 'var(--c-link)' : 'var(--c-fg)',
                cursor: currentFolderPath ? 'pointer' : 'default',
                fontSize: 11,
                fontFamily: 'monospace',
              }}
              title={t('fileTree.switchToRoot')}
            >
              ~/{folderName}
            </button>
            <span style={{ fontSize: 11, color: 'var(--c-fg-subtle)', fontFamily: 'monospace' }}>/</span>
            <span
              style={{
                fontSize: 11, color: 'var(--c-fg-subtle)',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                fontFamily: 'monospace',
              }}
              title={currentFolderPath || t('fileTree.root')}
            >
              {currentFolderPath || t('fileTree.root')}
            </span>
          </div>
        )}
      </div>
    </>
  );
};
