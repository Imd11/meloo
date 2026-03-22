import { useCallback, useEffect, useRef, useState } from 'react';
import {
  saveDirectoryHandle,
  loadDirectoryHandle,
  clearDirectoryHandle,
} from '../lib/fileTreeDb';

export interface FileEntry {
  name: string;
  handle: FileSystemFileHandle;
  lastModified: number;
  frontmatter?: string;
  parsedTitle?: string;
}

export type PermissionState = 'unknown' | 'granted' | 'prompt' | 'denied';
export type FileSyncState = 'idle' | 'saving' | 'saved' | 'error';

const POLL_INTERVAL_MS = 2000;
const DEBOUNCE_WRITE_MS = 1500;

async function readMdFiles(dir: FileSystemDirectoryHandle): Promise<FileEntry[]> {
  const entries: FileEntry[] = [];
  const promises: Promise<void>[] = [];

  for await (const [name, handle] of dir.entries()) {
    if (handle.kind === 'file' && name.endsWith('.md')) {
      const fileHandle = handle as FileSystemFileHandle;
      promises.push(
        fileHandle.getFile().then(async (f) => {
          const rawContent = await f.text();
          entries.push({
            name,
            handle: fileHandle,
            lastModified: f.lastModified,
            parsedTitle: parseFrontmatterTitle(rawContent) ?? undefined,
          });
        })
      );
    }
  }

  await Promise.all(promises);
  entries.sort((a, b) => a.name.localeCompare(b.name));
  return entries;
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
  const fallbackTitle = fallbackFileName.replace(/\.md$/, '');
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
  const fallbackTitle = fileName.replace(/\.md$/, '');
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

export function useFileTree(opts?: UseFileTreeOptions) {
  const [dirHandle, setDirHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [activeFile, setActiveFile] = useState<FileEntry | null>(null);
  const [permState, setPermState] = useState<PermissionState>('unknown');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileSyncState, setFileSyncState] = useState<FileSyncState>('idle');

  const pendingDocument = useRef<{ title: string; content: string } | null>(null);
  const writeTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const pollTimerRef = useRef<ReturnType<typeof setInterval>>();
  const activeFileRef = useRef<FileEntry | null>(null);
  const dirHandleRef = useRef<FileSystemDirectoryHandle | null>(null);

  activeFileRef.current = activeFile;
  dirHandleRef.current = dirHandle;

  const onExternalChangeRef = useRef(opts?.onExternalChange);
  onExternalChangeRef.current = opts?.onExternalChange;

  // Flush pending write to disk immediately
  const flushPendingWrite = useCallback(async () => {
    if (writeTimerRef.current) clearTimeout(writeTimerRef.current);
    const document = pendingDocument.current;
    const file = activeFileRef.current;
    if (document === null || !file) return;

    pendingDocument.current = null;
    try {
      setFileSyncState('saving');
      const nextRaw = serializeDocument(
        document.title,
        document.content,
        file.name,
        file.frontmatter
      );
      const writable = await file.handle.createWritable();
      await writable.write(nextRaw);
      await writable.close();
      const updated = await file.handle.getFile();
      const parsed = parseDocument(nextRaw, file.name);
      setActiveFile({
        ...file,
        lastModified: updated.lastModified,
        parsedTitle: parsed.title,
        frontmatter: parsed.frontmatter,
      });
      setFiles((prev) =>
        prev.map((f) =>
          f.name === file.name ? { ...f, lastModified: updated.lastModified } : f
        )
      );
      setFileSyncState('saved');
    } catch {
      setFileSyncState('error');
    }
  }, []);

  // Start polling when we have a granted handle
  const startPolling = useCallback((dir: FileSystemDirectoryHandle) => {
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);

    pollTimerRef.current = setInterval(async () => {
      try {
        const updated = await readMdFiles(dir);
        const active = activeFileRef.current;

        if (active) {
          const updatedActive = updated.find((f) => f.name === active.name);
          if (updatedActive && updatedActive.lastModified !== active.lastModified) {
            // External change detected
            const file = await updatedActive.handle.getFile();
            const rawContent = await file.text();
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
            prev.length !== updated.length ||
            updated.some((u, i) => prev[i]?.name !== u.name || prev[i]?.lastModified !== u.lastModified);
          return hasChange ? updated : prev;
        });
      } catch {
        // ignore poll errors
      }
    }, POLL_INTERVAL_MS);
  }, []);

  // Initialize from IndexedDB on mount
  useEffect(() => {
    void (async () => {
      setIsLoading(true);
      try {
        const handle = await loadDirectoryHandle();
        if (!handle) {
          setPermState('unknown');
          return;
        }

        const perm = await handle.queryPermission({ mode: 'readwrite' });

        if (perm === 'granted') {
          setDirHandle(handle);
          setPermState('granted');
          const mdFiles = await readMdFiles(handle);
          setFiles(mdFiles);
          startPolling(handle);
        } else if (perm === 'prompt') {
          setDirHandle(handle);
          setPermState('prompt');
        } else {
          await clearDirectoryHandle();
          setPermState('denied');
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : '初始化失败');
      } finally {
        setIsLoading(false);
      }
    })();

    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      if (writeTimerRef.current) clearTimeout(writeTimerRef.current);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const bindDirectory = useCallback(async () => {
    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      await saveDirectoryHandle(handle);
      setDirHandle(handle);
      setPermState('granted');
      setError(null);
      const mdFiles = await readMdFiles(handle);
      setFiles(mdFiles);
      startPolling(handle);
    } catch (e) {
      if (e instanceof Error && e.name !== 'AbortError') {
        setError(e.message);
      }
    }
  }, [startPolling]);

  const unbindDirectory = useCallback(async () => {
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    await clearDirectoryHandle();
    setDirHandle(null);
    setFiles([]);
    setActiveFile(null);
    setPermState('unknown');
    setFileSyncState('idle');
    pendingDocument.current = null;
  }, []);

  const requestPermission = useCallback(async () => {
    const handle = dirHandleRef.current;
    if (!handle) return;
    try {
      const perm = await handle.requestPermission({ mode: 'readwrite' });
      if (perm === 'granted') {
        setPermState('granted');
        const mdFiles = await readMdFiles(handle);
        setFiles(mdFiles);
        startPolling(handle);
      } else {
        setPermState(perm as PermissionState);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '授权失败');
    }
  }, [startPolling]);

  const openFile = useCallback(
    async (entry: FileEntry, currentDocument: { title: string; content: string }) => {
      // Flush pending write to current active file first
      pendingDocument.current = currentDocument;
      await flushPendingWrite();

      try {
        const file = await entry.handle.getFile();
        const rawContent = await file.text();
        const parsed = parseDocument(rawContent, entry.name);
        const nextEntry = {
          ...entry,
          lastModified: file.lastModified,
          parsedTitle: parsed.title,
          frontmatter: parsed.frontmatter,
        };
        setActiveFile({
          ...nextEntry,
        });
        setFiles((prev) =>
          prev.map((fileEntry) => (fileEntry.name === entry.name ? nextEntry : fileEntry))
        );
        setFileSyncState('saved');
        onExternalChangeRef.current?.(parsed.body, parsed.title);
      } catch (e) {
        setFileSyncState('error');
        setError(e instanceof Error ? e.message : '打开文件失败');
      }
    },
    [flushPendingWrite]
  );

  const notifyDocumentChange = useCallback((document: { title: string; content: string }) => {
    pendingDocument.current = document;
    if (writeTimerRef.current) clearTimeout(writeTimerRef.current);
    if (activeFileRef.current) {
      setFileSyncState('saving');
    }

    writeTimerRef.current = setTimeout(async () => {
      const file = activeFileRef.current;
      if (!file || pendingDocument.current === null) return;

      const nextDocument = pendingDocument.current;
      pendingDocument.current = null;
      try {
        const nextRaw = serializeDocument(
          nextDocument.title,
          nextDocument.content,
          file.name,
          file.frontmatter
        );
        const writable = await file.handle.createWritable();
        await writable.write(nextRaw);
        await writable.close();
        const updated = await file.handle.getFile();
        const parsed = parseDocument(nextRaw, file.name);
        const newEntry = {
          ...file,
          lastModified: updated.lastModified,
          parsedTitle: parsed.title,
          frontmatter: parsed.frontmatter,
        };
        setActiveFile(newEntry);
        setFiles((prev) =>
          prev.map((f) => (f.name === file.name ? newEntry : f))
        );
        setFileSyncState('saved');
      } catch {
        setFileSyncState('error');
      }
    }, DEBOUNCE_WRITE_MS);
  }, []);

  const createFile = useCallback(
    async (name: string) => {
      const dir = dirHandleRef.current;
      if (!dir) return null;

      const safeName = name.endsWith('.md') ? name : `${name}.md`;
      try {
        const fileHandle = await dir.getFileHandle(safeName, { create: true });
        const file = await fileHandle.getFile();
        const entry: FileEntry = { name: safeName, handle: fileHandle, lastModified: file.lastModified };
        setFiles((prev) => [...prev, entry].sort((a, b) => a.name.localeCompare(b.name)));
        return entry;
      } catch (e) {
        setError(e instanceof Error ? e.message : '创建文件失败');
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
        await dir.removeEntry(entry.name);
        setFiles((prev) => prev.filter((f) => f.name !== entry.name));
        if (activeFileRef.current?.name === entry.name) {
          setActiveFile(null);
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

      const safeName = newName.endsWith('.md') ? newName : `${newName}.md`;
      try {
        // Read → create new → write → delete old
        const oldFile = await entry.handle.getFile();
        const content = await oldFile.text();
        const newHandle = await dir.getFileHandle(safeName, { create: true });
        const writable = await newHandle.createWritable();
        await writable.write(content);
        await writable.close();
        await dir.removeEntry(entry.name);

        const newFile = await newHandle.getFile();
        const newEntry: FileEntry = { name: safeName, handle: newHandle, lastModified: newFile.lastModified };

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
      } catch (e) {
        setError(e instanceof Error ? e.message : '重命名失败');
      }
    },
    []
  );

  return {
    dirHandle,
    files,
    activeFile,
    fileSyncState,
    permState,
    isLoading,
    error,
    bindDirectory,
    unbindDirectory,
    requestPermission,
    openFile,
    notifyDocumentChange,
    createFile,
    deleteFile,
    renameFile,
  };
}
