import { useCallback, useEffect, useRef, useState } from 'react';
import {
  saveDirectoryHandle,
  loadDirectoryHandle,
  clearDirectoryHandle,
  saveLastActiveFilePath,
  loadLastActiveFilePath,
  clearLastActiveFilePath,
} from '../lib/fileTreeDb';
import { importDocumentFile } from '../lib/documentImport';

export interface FileEntry {
  name: string;
  baseName: string;
  parentPath: string;
  fileType: 'md' | 'docx' | 'pdf';
  handle: FileSystemFileHandle;
  lastModified: number;
  frontmatter?: string;
  parsedTitle?: string;
}

export type PermissionState = 'unknown' | 'granted' | 'prompt' | 'denied';
export type FileSyncState = 'idle' | 'saving' | 'saved' | 'error';

const POLL_INTERVAL_MS = 2000;
const DEBOUNCE_WRITE_MS = 1500;

const getBaseName = (path: string): string => path.split('/').filter(Boolean).pop() ?? path;
const getSupportedFileType = (name: string): FileEntry['fileType'] | null => {
  const lowerName = name.toLowerCase();
  if (lowerName.endsWith('.md')) return 'md';
  if (lowerName.endsWith('.docx')) return 'docx';
  if (lowerName.endsWith('.pdf')) return 'pdf';
  return null;
};
const ensureFileExtension = (name: string, fileType: FileEntry['fileType']): string => {
  const lowerName = name.toLowerCase();
  if (fileType === 'md') {
    return lowerName.endsWith('.md') ? name : `${name}.md`;
  }
  if (fileType === 'docx') {
    return lowerName.endsWith('.docx') ? name : `${name}.docx`;
  }
  return lowerName.endsWith('.pdf') ? name : `${name}.pdf`;
};

const getParentPath = (path: string): string => {
  const parts = path.split('/').filter(Boolean);
  parts.pop();
  return parts.join('/');
};

interface DirectorySnapshot {
  files: FileEntry[];
  folders: string[];
}

async function readDirectorySnapshot(
  dir: FileSystemDirectoryHandle,
  parentPath = ''
): Promise<DirectorySnapshot> {
  const files: FileEntry[] = [];
  const folders: string[] = [];
  const promises: Promise<void>[] = [];

  for await (const [name, handle] of dir.entries()) {
    const currentPath = parentPath ? `${parentPath}/${name}` : name;
    const fileType = handle.kind === 'file' ? getSupportedFileType(name) : null;
    if (handle.kind === 'file' && fileType) {
      const fileHandle = handle as FileSystemFileHandle;
      promises.push(
        fileHandle.getFile().then(async (f) => {
          const rawContent = fileType === 'md' ? await f.text() : '';
          files.push({
            name: currentPath,
            baseName: name,
            parentPath,
            fileType,
            handle: fileHandle,
            lastModified: f.lastModified,
            parsedTitle: fileType === 'md' ? parseFrontmatterTitle(rawContent) ?? undefined : undefined,
          });
        })
      );
    } else if (handle.kind === 'directory') {
      folders.push(currentPath);
      promises.push(
        readDirectorySnapshot(handle as FileSystemDirectoryHandle, currentPath).then((nested) => {
          files.push(...nested.files);
          folders.push(...nested.folders);
        })
      );
    }
  }

  await Promise.all(promises);
  files.sort((a, b) => a.name.localeCompare(b.name));
  folders.sort((a, b) => a.localeCompare(b));
  return { files, folders };
}

function parseFrontmatterTitle(content: string): string | null {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return null;
  const titleLine = match[1].split('\n').find((l) => l.startsWith('title:'));
  if (!titleLine) return null;
  return titleLine.replace(/^title:\s*/, '').replace(/^["']|["']$/g, '').trim() || null;
}

interface ParsedDocument {
  title: string;
  body: string;
  frontmatter?: string;
}

function parseDocument(rawContent: string, fallbackFileName: string): ParsedDocument {
  const normalized = rawContent.replace(/\r\n?/g, '\n');
  const fallbackTitle = getBaseName(fallbackFileName).replace(/\.md$/, '');
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?/);

  if (!match) {
    return {
      title: fallbackTitle,
      body: normalized,
    };
  }

  const frontmatter = match[1];
  const title = parseFrontmatterTitle(normalized) ?? fallbackTitle;
  const body = normalized.slice(match[0].length);

  return {
    title,
    body,
    frontmatter,
  };
}

function serializeDocument(
  title: string,
  body: string,
  fileName: string,
  existingFrontmatter?: string
): string {
  const normalizedBody = body.replace(/\r\n?/g, '\n');
  const fallbackTitle = getBaseName(fileName).replace(/\.md$/, '');
  const normalizedTitle = title.trim();
  const shouldWriteFrontmatter = Boolean(existingFrontmatter) || (normalizedTitle.length > 0 && normalizedTitle !== fallbackTitle);

  if (!shouldWriteFrontmatter) {
    return normalizedBody;
  }

  const otherFrontmatterLines = (existingFrontmatter ?? '')
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('title:'));
  const nextTitle = normalizedTitle || fallbackTitle;
  const frontmatterLines = [
    '---',
    `title: ${JSON.stringify(nextTitle)}`,
    ...otherFrontmatterLines,
    '---',
  ];

  return `${frontmatterLines.join('\n')}\n${normalizedBody}`;
}

interface UseFileTreeOptions {
  onExternalChange?: (content: string, title: string) => void;
}

async function getDirectoryHandleByPath(
  root: FileSystemDirectoryHandle,
  path: string,
  options?: { create?: boolean }
): Promise<FileSystemDirectoryHandle> {
  let current = root;
  const parts = path.split('/').filter(Boolean);
  for (const part of parts) {
    current = await current.getDirectoryHandle(part, options);
  }
  return current;
}

function isPathWithin(path: string, targetPath: string): boolean {
  return path === targetPath || path.startsWith(`${targetPath}/`);
}

function replacePathPrefix(path: string, fromPath: string, toPath: string): string {
  if (path === fromPath) return toPath;
  return `${toPath}${path.slice(fromPath.length)}`;
}

function sanitizeFolderName(name: string): string {
  return name.trim().replace(/^\/+|\/+$/g, '');
}

async function assertNameAvailable(
  dir: FileSystemDirectoryHandle,
  name: string,
  ignoreName?: string
): Promise<void> {
  for await (const [entryName] of dir.entries()) {
    if (entryName === name && entryName !== ignoreName) {
      throw new Error(`"${name}" 已存在`);
    }
  }
}

async function copyDirectoryContents(
  source: FileSystemDirectoryHandle,
  target: FileSystemDirectoryHandle
): Promise<void> {
  for await (const [name, handle] of source.entries()) {
    if (handle.kind === 'file') {
      const sourceFile = await (handle as FileSystemFileHandle).getFile();
      const targetFile = await target.getFileHandle(name, { create: true });
      const writable = await targetFile.createWritable();
      await writable.write(await sourceFile.arrayBuffer());
      await writable.close();
      continue;
    }

    const childTarget = await target.getDirectoryHandle(name, { create: true });
    await copyDirectoryContents(handle as FileSystemDirectoryHandle, childTarget);
  }
}

export function useFileTree(opts?: UseFileTreeOptions) {
  const [dirHandle, setDirHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [folders, setFolders] = useState<string[]>([]);
  const [activeFile, setActiveFile] = useState<FileEntry | null>(null);
  const [currentFile, setCurrentFile] = useState<FileEntry | null>(null);
  const [permState, setPermState] = useState<PermissionState>('unknown');
  const [isLoading, setIsLoading] = useState(true);
  const workspaceGeneration = useRef(0);
  const openGeneration = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const [fileSyncState, setFileSyncState] = useState<FileSyncState>('idle');

  const pendingDocument = useRef<{ title: string; content: string } | null>(null);
  const writeTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const inFlightWrite = useRef<Promise<boolean> | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval>>();
  const activeFileRef = useRef<FileEntry | null>(null);
  const currentFileRef = useRef<FileEntry | null>(null);
  const dirHandleRef = useRef<FileSystemDirectoryHandle | null>(null);

  activeFileRef.current = activeFile;
  currentFileRef.current = currentFile;
  dirHandleRef.current = dirHandle;

  const onExternalChangeRef = useRef(opts?.onExternalChange);
  onExternalChangeRef.current = opts?.onExternalChange;

  // Flush pending write to disk immediately
  const flushPendingWrite = useCallback(async () => {
    if (writeTimerRef.current) clearTimeout(writeTimerRef.current);
    while (inFlightWrite.current) {
      if (!await inFlightWrite.current) return false;
    }
    const document = pendingDocument.current;
    const file = activeFileRef.current;
    if (document === null || !file) return true;

    pendingDocument.current = null;
    const write = async () => {
      try {
        setFileSyncState('saving');
        const nextRaw = serializeDocument(document.title, document.content, file.name, file.frontmatter);
        const writable = await file.handle.createWritable();
        await writable.write(nextRaw);
        await writable.close();
        const updated = await file.handle.getFile();
        const parsed = parseDocument(nextRaw, file.name);
        const nextEntry = {
          ...file, lastModified: updated.lastModified, parsedTitle: parsed.title, frontmatter: parsed.frontmatter,
        };
        setActiveFile(nextEntry);
        setFiles((prev) => prev.map((entry) => entry.name === file.name ? nextEntry : entry));
        setFileSyncState('saved');
        return true;
      } catch (error) {
        pendingDocument.current ??= document;
        setFileSyncState('error');
        setError(error instanceof Error ? error.message : '保存文件失败');
        return false;
      }
    };
    inFlightWrite.current = write().finally(() => { inFlightWrite.current = null; });
    return inFlightWrite.current;
  }, []);

  // Start polling when we have a granted handle
  const startPolling = useCallback((dir: FileSystemDirectoryHandle) => {
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);

    pollTimerRef.current = setInterval(async () => {
      try {
        const updated = await readDirectorySnapshot(dir);
        const active = activeFileRef.current;

        if (active && !pendingDocument.current && !inFlightWrite.current) {
          const updatedActive = updated.files.find((f) => f.name === active.name);
          if (updatedActive && updatedActive.lastModified !== active.lastModified) {
            // External change detected
            const file = await updatedActive.handle.getFile();
            const rawContent = await file.text();
            if (activeFileRef.current?.name !== active.name || pendingDocument.current || inFlightWrite.current) return;
            const parsed = parseDocument(rawContent, active.name);
            setActiveFile({
              ...updatedActive,
              parsedTitle: parsed.title,
              frontmatter: parsed.frontmatter,
            });
            onExternalChangeRef.current?.(parsed.body, parsed.title);
          }
        }

        setFiles((prev) => {
          const hasChange =
            prev.length !== updated.files.length ||
            updated.files.some((u, i) => prev[i]?.name !== u.name || prev[i]?.lastModified !== u.lastModified);
          return hasChange ? updated.files : prev;
        });
        setFolders((prev) => {
          const hasChange =
            prev.length !== updated.folders.length ||
            updated.folders.some((folder, index) => prev[index] !== folder);
          return hasChange ? updated.folders : prev;
        });
      } catch {
        // ignore poll errors
      }
    }, POLL_INTERVAL_MS);
  }, []);

  const restoreFileEntry = useCallback(
    async (entry: FileEntry, isCurrent: () => boolean = () => true) => {
      try {
        const file = await entry.handle.getFile();
        if (entry.fileType === 'md') {
          const rawContent = await file.text();
          if (!isCurrent()) return false;
          const parsed = parseDocument(rawContent, entry.name);
          const nextEntry = {
            ...entry,
            lastModified: file.lastModified,
            parsedTitle: parsed.title,
            frontmatter: parsed.frontmatter,
          };
          setActiveFile(nextEntry);
          setCurrentFile(nextEntry);
          setFiles((prev) =>
            prev.map((fileEntry) => (fileEntry.name === entry.name ? nextEntry : fileEntry))
          );
          setFileSyncState('saved');
          void saveLastActiveFilePath(entry.name);
          onExternalChangeRef.current?.(parsed.body, parsed.title);
          return true;
        }

        const imported = await importDocumentFile(file);
        if (!isCurrent()) return false;
        const nextEntry = {
          ...entry,
          lastModified: file.lastModified,
        };
        setActiveFile(null);
        setCurrentFile(nextEntry);
        setFileSyncState('idle');
        void saveLastActiveFilePath(entry.name);
        onExternalChangeRef.current?.(imported.content, imported.title);
        return true;
      } catch (e) {
        if (!isCurrent()) return false;
        setFileSyncState('error');
        setError(e instanceof Error ? e.message : '打开文件失败');
        return false;
      }
    },
    []
  );

  const restoreWorkspace = useCallback(async (handle: FileSystemDirectoryHandle, isCurrent: () => boolean) => {
    const snapshot = await readDirectorySnapshot(handle);
    if (!isCurrent()) return;
    setFiles(snapshot.files);
    setFolders(snapshot.folders);
    const lastActiveFilePath = await loadLastActiveFilePath();
    if (!isCurrent()) return;
    if (lastActiveFilePath) {
      const lastActiveEntry = snapshot.files.find((entry) => entry.name === lastActiveFilePath);
      if (lastActiveEntry) await restoreFileEntry(lastActiveEntry, isCurrent);
      else await clearLastActiveFilePath();
    }
    if (isCurrent()) startPolling(handle);
  }, [restoreFileEntry, startPolling]);

  // Initialize from IndexedDB on mount
  useEffect(() => {
    const generation = ++workspaceGeneration.current;
    const isCurrent = () => generation === workspaceGeneration.current;
    void (async () => {
      setIsLoading(true);
      try {
        const handle = await loadDirectoryHandle();
        if (!isCurrent()) return;
        if (!handle) {
          setPermState('unknown');
          return;
        }

        const perm = await handle.queryPermission({ mode: 'readwrite' });
        if (!isCurrent()) return;

        if (perm === 'granted') {
          setDirHandle(handle);
          setPermState('granted');
          await restoreWorkspace(handle, isCurrent);
        } else if (perm === 'prompt') {
          setDirHandle(handle);
          setPermState('prompt');
        } else {
          await clearDirectoryHandle();
          setPermState('denied');
        }
      } catch (e) {
        if (isCurrent()) setError(e instanceof Error ? e.message : '初始化失败');
      } finally {
        if (isCurrent()) setIsLoading(false);
      }
    })();

    return () => {
      workspaceGeneration.current++;
      openGeneration.current++;
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      if (writeTimerRef.current) clearTimeout(writeTimerRef.current);
    };
  }, [restoreWorkspace]);

  const bindDirectory = useCallback(async () => {
    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      await saveDirectoryHandle(handle);
      setDirHandle(handle);
      setPermState('granted');
      setError(null);
      const snapshot = await readDirectorySnapshot(handle);
      setFiles(snapshot.files);
      setFolders(snapshot.folders);
      startPolling(handle);
    } catch (e) {
      if (e instanceof Error && e.name !== 'AbortError') {
        setError(e.message);
      }
    }
  }, [startPolling]);

  const unbindDirectory = useCallback(async () => {
    workspaceGeneration.current++;
    openGeneration.current++;
    if (!await flushPendingWrite()) return;
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    await clearDirectoryHandle();
    setDirHandle(null);
    setFiles([]);
    setFolders([]);
    setActiveFile(null);
    setCurrentFile(null);
    setPermState('unknown');
    setFileSyncState('idle');
    pendingDocument.current = null;
  }, [flushPendingWrite]);

  const requestPermission = useCallback(async () => {
    const handle = dirHandleRef.current;
    if (!handle) return;
    const generation = ++workspaceGeneration.current;
    const isCurrent = () => generation === workspaceGeneration.current;
    setIsLoading(true);
    try {
      const perm = await handle.requestPermission({ mode: 'readwrite' });
      if (!isCurrent()) return;
      setPermState(perm as PermissionState);
      if (perm === 'granted') await restoreWorkspace(handle, isCurrent);
    } catch (e) {
      if (isCurrent()) setError(e instanceof Error ? e.message : '授权失败');
    } finally {
      if (isCurrent()) setIsLoading(false);
    }
  }, [restoreWorkspace]);

  const openFile = useCallback(
    async (entry: FileEntry) => {
      const generation = ++openGeneration.current;
      if (!await flushPendingWrite()) return false;
      const isCurrent = () => generation === openGeneration.current;
      return isCurrent() && restoreFileEntry(entry, isCurrent);
    },
    [flushPendingWrite, restoreFileEntry]
  );

  const startNewDraft = useCallback(async (currentDocument?: { title: string; content: string }) => {
    if (currentDocument && activeFileRef.current) {
      pendingDocument.current = currentDocument;
      await flushPendingWrite();
    }

    setActiveFile(null);
    setCurrentFile(null);
    setFileSyncState('idle');
    if (dirHandleRef.current) await clearLastActiveFilePath();
  }, [flushPendingWrite]);

  const notifyDocumentChange = useCallback((document: { title: string; content: string }) => {
    pendingDocument.current = document;
    if (writeTimerRef.current) clearTimeout(writeTimerRef.current);
    if (activeFileRef.current) {
      setFileSyncState('saving');
    }

    writeTimerRef.current = setTimeout(() => { void flushPendingWrite(); }, DEBOUNCE_WRITE_MS);
  }, [flushPendingWrite]);

  const createFile = useCallback(
    async (name: string, parentPath = '') => {
      const dir = dirHandleRef.current;
      if (!dir) return null;

      const safeName = name.endsWith('.md') ? name : `${name}.md`;
      try {
        const parentDir = parentPath
          ? await getDirectoryHandleByPath(dir, parentPath, { create: true })
          : dir;
        await assertNameAvailable(parentDir, safeName);
        const fileHandle = await parentDir.getFileHandle(safeName, { create: true });
        const file = await fileHandle.getFile();
        const entry: FileEntry = {
          name: parentPath ? `${parentPath}/${safeName}` : safeName,
          baseName: safeName,
          parentPath,
          fileType: 'md',
          handle: fileHandle,
          lastModified: file.lastModified,
        };
        setFiles((prev) => [...prev, entry].sort((a, b) => a.name.localeCompare(b.name)));
        return entry;
      } catch (e) {
        setError(e instanceof Error ? e.message : '创建文件失败');
        return null;
      }
    },
    []
  );

  const createMarkdownDocument = useCallback(
    async (
      name: string,
      document: { title: string; content: string },
      currentDocument?: { title: string; content: string },
      parentPath = '',
    ) => {
      const dir = dirHandleRef.current;
      if (!dir) return null;

      if (currentDocument && activeFileRef.current) {
        pendingDocument.current = currentDocument;
        if (!await flushPendingWrite()) return null;
      }

      const safeName = ensureFileExtension(name, 'md');
      try {
        const parentDir = parentPath
          ? await getDirectoryHandleByPath(dir, parentPath, { create: true })
          : dir;
        await assertNameAvailable(parentDir, safeName);
        const fileHandle = await parentDir.getFileHandle(safeName, { create: true });
        const rawContent = serializeDocument(document.title, document.content, safeName);
        const writable = await fileHandle.createWritable();
        await writable.write(rawContent);
        await writable.close();
        const file = await fileHandle.getFile();
        const parsed = parseDocument(rawContent, safeName);
        const entry: FileEntry = {
          name: parentPath ? `${parentPath}/${safeName}` : safeName,
          baseName: safeName,
          parentPath,
          fileType: 'md',
          handle: fileHandle,
          lastModified: file.lastModified,
          parsedTitle: parsed.title,
          frontmatter: parsed.frontmatter,
        };

        setFiles((prev) =>
          prev
            .filter((fileEntry) => fileEntry.name !== entry.name)
            .concat(entry)
            .sort((a, b) => a.name.localeCompare(b.name))
        );
        setActiveFile(entry);
        setCurrentFile(entry);
        setFileSyncState('saved');
        void saveLastActiveFilePath(entry.name);
        onExternalChangeRef.current?.(parsed.body, parsed.title);
        return entry;
      } catch (e) {
        setError(e instanceof Error ? e.message : '创建文件失败');
        return null;
      }
    },
    [flushPendingWrite]
  );

  const createFolder = useCallback(
    async (name: string, parentPath = '') => {
      const dir = dirHandleRef.current;
      if (!dir) return null;

      const folderName = sanitizeFolderName(name);
      if (!folderName) return null;

      try {
        const parentDir = parentPath
          ? await getDirectoryHandleByPath(dir, parentPath, { create: true })
          : dir;
        await parentDir.getDirectoryHandle(folderName, { create: true });
        const folderPath = parentPath ? `${parentPath}/${folderName}` : folderName;
        setFolders((prev) =>
          prev.includes(folderPath)
            ? prev
            : [...prev, folderPath].sort((a, b) => a.localeCompare(b))
        );
        return folderPath;
      } catch (e) {
        setError(e instanceof Error ? e.message : '创建文件夹失败');
        return null;
      }
    },
    []
  );

  const deleteFile = useCallback(
    async (entry: FileEntry) => {
      const dir = dirHandleRef.current;
      if (!dir) return;
      try {
        const parentDir = entry.parentPath
          ? await getDirectoryHandleByPath(dir, entry.parentPath)
          : dir;
        await parentDir.removeEntry(entry.baseName);
        setFiles((prev) => prev.filter((f) => f.name !== entry.name));
        if (activeFileRef.current?.name === entry.name) {
          setActiveFile(null);
        }
        if (currentFileRef.current?.name === entry.name) {
          setCurrentFile(null);
          void clearLastActiveFilePath();
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : '删除文件失败');
      }
    },
    []
  );

  const renameFile = useCallback(
    async (entry: FileEntry, newName: string) => {
      const dir = dirHandleRef.current;
      if (!dir) return;

      const safeName = ensureFileExtension(newName, entry.fileType);
      try {
        if (activeFileRef.current?.name === entry.name) {
          if (!await flushPendingWrite()) return;
        }
        const parentDir = entry.parentPath
          ? await getDirectoryHandleByPath(dir, entry.parentPath)
          : dir;
        await assertNameAvailable(parentDir, safeName, entry.baseName);
        // Read → create new → write → delete old
        const oldFile = await entry.handle.getFile();
        const content = await oldFile.text();
        const newHandle = await parentDir.getFileHandle(safeName, { create: true });
        const writable = await newHandle.createWritable();
        await writable.write(content);
        await writable.close();
        await parentDir.removeEntry(entry.baseName);

        const newFile = await newHandle.getFile();
        const nextPath = entry.parentPath ? `${entry.parentPath}/${safeName}` : safeName;
        const newEntry: FileEntry = {
          name: nextPath,
          baseName: safeName,
          parentPath: entry.parentPath,
          fileType: entry.fileType,
          handle: newHandle,
          lastModified: newFile.lastModified,
        };

        setFiles((prev) =>
          prev
            .filter((f) => f.name !== entry.name)
            .concat(newEntry)
            .sort((a, b) => a.name.localeCompare(b.name))
        );

        if (activeFileRef.current?.name === entry.name) {
          const parsedTitle = parseFrontmatterTitle(content) ?? undefined;
          setActiveFile({ ...newEntry, parsedTitle });
        }
        if (currentFileRef.current?.name === entry.name) {
          const parsedTitle = entry.fileType === 'md' ? parseFrontmatterTitle(content) ?? undefined : undefined;
          setCurrentFile({ ...newEntry, parsedTitle });
          void saveLastActiveFilePath(nextPath);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : '重命名失败');
      }
    },
    [flushPendingWrite]
  );

  const deleteFolder = useCallback(
    async (path: string) => {
      const dir = dirHandleRef.current;
      if (!dir) return;

      try {
        const folderName = getBaseName(path);
        const parentPath = getParentPath(path);
        const parentDir = parentPath
          ? await getDirectoryHandleByPath(dir, parentPath)
          : dir;
        await parentDir.removeEntry(folderName, { recursive: true });

        setFolders((prev) => prev.filter((folderPath) => !isPathWithin(folderPath, path)));
        setFiles((prev) => prev.filter((entry) => !isPathWithin(entry.name, path)));

        if (activeFileRef.current && isPathWithin(activeFileRef.current.name, path)) {
          setActiveFile(null);
          pendingDocument.current = null;
          setFileSyncState('idle');
        }
        if (currentFileRef.current && isPathWithin(currentFileRef.current.name, path)) {
          setCurrentFile(null);
          void clearLastActiveFilePath();
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : '删除文件夹失败');
      }
    },
    []
  );

  const renameFolder = useCallback(
    async (path: string, newName: string) => {
      const dir = dirHandleRef.current;
      if (!dir) return;

      const folderName = sanitizeFolderName(newName);
      if (!folderName) return;

      const currentName = getBaseName(path);
      if (folderName === currentName) return;

      const activePath = activeFileRef.current?.name;
      if (activePath && isPathWithin(activePath, path)) {
        if (!await flushPendingWrite()) return;
      }

      const parentPath = getParentPath(path);
      const nextPath = parentPath ? `${parentPath}/${folderName}` : folderName;
      let createdTarget = false;

      try {
        const parentDir = parentPath
          ? await getDirectoryHandleByPath(dir, parentPath)
          : dir;
        await assertNameAvailable(parentDir, folderName, currentName);

        const sourceDir = await parentDir.getDirectoryHandle(currentName);
        const targetDir = await parentDir.getDirectoryHandle(folderName, { create: true });
        createdTarget = true;
        await copyDirectoryContents(sourceDir, targetDir);
        await parentDir.removeEntry(currentName, { recursive: true });

        const snapshot = await readDirectorySnapshot(dir);
        setFiles(snapshot.files);
        setFolders(snapshot.folders);

        if (activeFileRef.current && isPathWithin(activeFileRef.current.name, path)) {
          const nextActivePath = replacePathPrefix(activeFileRef.current.name, path, nextPath);
          setActiveFile(snapshot.files.find((entry) => entry.name === nextActivePath) ?? null);
        }

        if (currentFileRef.current && isPathWithin(currentFileRef.current.name, path)) {
          const nextCurrentPath = replacePathPrefix(currentFileRef.current.name, path, nextPath);
          setCurrentFile(snapshot.files.find((entry) => entry.name === nextCurrentPath) ?? null);
          void saveLastActiveFilePath(nextCurrentPath);
        }
      } catch (e) {
        if (createdTarget) {
          try {
            const parentDir = parentPath
              ? await getDirectoryHandleByPath(dir, parentPath)
              : dir;
            await parentDir.removeEntry(folderName, { recursive: true });
          } catch {
            // Ignore rollback failures and surface the original error below.
          }
        }
        setError(e instanceof Error ? e.message : '重命名文件夹失败');
      }
    },
    [flushPendingWrite]
  );

  return {
    dirHandle,
    files,
    folders,
    activeFile,
    currentFile,
    fileSyncState,
    permState,
    isLoading,
    error,
    bindDirectory,
    unbindDirectory,
    requestPermission,
    openFile,
    notifyDocumentChange,
    startNewDraft,
    createFile,
    createMarkdownDocument,
    createFolder,
    deleteFile,
    renameFile,
    deleteFolder,
    renameFolder,
  };
}
