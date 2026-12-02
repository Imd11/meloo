import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FileTree } from './components/FileTree';
import { useFileTree } from './hooks/useFileTree';
import { useDraftRestore } from './hooks/useDraft';
import * as fileTreeDb from './lib/fileTreeDb';
import { loadDraft } from '@/shared/storage';
import type { DraftContent } from '@/shared/types';

vi.mock('./i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock('./lib/documentImport', () => ({ importDocumentFile: vi.fn() }));
vi.mock('./lib/fileTreeDb', () => ({
  loadDirectoryHandle: vi.fn(), loadLastActiveFilePath: vi.fn(),
  saveLastActiveFilePath: vi.fn(), clearLastActiveFilePath: vi.fn(),
}));
vi.mock('@/shared/storage', () => ({ loadDraft: vi.fn(), saveDraft: vi.fn(), clearDraft: vi.fn() }));

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

function file(name: string, initial: string) {
  let content = initial;
  const createWritable = vi.fn(async () => ({
    write: async (value: string) => { content = value; },
    close: async () => {},
  }));
  return {
    name, kind: 'file', createWritable,
    getFile: async () => ({ text: async () => content, lastModified: 1 }),
  };
}

async function openWorkspace(permission: 'granted' | 'prompt') {
  const first = file('first.md', 'keep this text');
  const entries = new Map([[first.name, first]]);
  const directory = {
    queryPermission: async () => permission,
    requestPermission: async () => 'granted',
    entries: () => entries.entries(),
    getFileHandle: async (name: string) => {
      const next = file(name, '');
      entries.set(name, next);
      return next;
    },
  };
  vi.mocked(fileTreeDb.loadDirectoryHandle).mockResolvedValue(directory as unknown as FileSystemDirectoryHandle);
  vi.mocked(fileTreeDb.loadLastActiveFilePath).mockResolvedValue(first.name);
  const onRestore = vi.fn();
  const onFileChange = vi.fn();
  let tree!: ReturnType<typeof useFileTree>;
  function Editor() {
    tree = useFileTree({ onExternalChange: onFileChange });
    useDraftRestore(!tree.isLoading && !tree.dirHandle, onRestore);
    return null;
  }
  await act(async () => { root.render(createElement(Editor)); });
  return { current: () => tree, first, onFileChange, onRestore };
}

describe('project editor restoration and switching', () => {
  it('restores the local document after permission is granted without reading a browser draft', async () => {
    const editor = await openWorkspace('prompt');
    expect(editor.onFileChange).not.toHaveBeenCalled();
    await act(async () => { await editor.current().requestPermission(); });
    expect(editor.onFileChange).toHaveBeenCalledWith('keep this text', 'first');
    expect(loadDraft).not.toHaveBeenCalled();
  });

  it.each([false, true])('preserves the old file when creating and opening another file (edited: %s)', async (edited) => {
    const editor = await openWorkspace('granted');
    if (edited) {
      act(() => editor.current().notifyDocumentChange({ title: 'first', content: 'pending edits' }));
    }
    await act(async () => {
      const entry = await editor.current().createFile('second.md');
      expect(entry).toBeTruthy();
      expect(await editor.current().openFile(entry!)).toBe(true);
    });
    expect(await (await editor.first.getFile()).text()).toBe(edited ? 'pending edits' : 'keep this text');
    expect(editor.first.createWritable).toHaveBeenCalledTimes(edited ? 1 : 0);
    expect(editor.current().currentFile?.name).toBe('second.md');
  });

  it('keeps the previous file open when a pending write fails', async () => {
    const editor = await openWorkspace('granted');
    editor.first.createWritable.mockRejectedValueOnce(new Error('write denied'));
    await act(async () => {
      editor.current().notifyDocumentChange({ title: 'first', content: 'retry these edits' });
      const entry = await editor.current().createFile('second.md');
      expect(await editor.current().openFile(entry!)).toBe(false);
    });
    expect(editor.current().currentFile?.name).toBe('first.md');
    expect(editor.current().fileSyncState).toBe('error');
  });
});

describe('standalone draft restoration', () => {
  const target = { id: 'group', label: 'My group' };
  const draft: DraftContent = {
    title: 'previous title', content: 'previous text', contentType: 'post', savedAt: 1,
    imageDataUrls: ['image'], coverImageDataUrl: 'cover', audioDataUrl: 'audio',
    selectedPlatformIds: ['substack', 'substack-note', 'channels', 'zsxq-post'],
    selectedTargets: { substack: target, channels: target, 'zsxq-post': target },
  };
  const restore = vi.fn();
  function Editor({ enabled }: { enabled: boolean }) {
    useDraftRestore(enabled, restore);
    return null;
  }
  it('opens the URL importer when no folder is bound', async () => {
    const onOpenCreateDialog = vi.fn();
    await act(async () => { root.render(createElement(FileTree, {
      dirHandle: null, files: [], folders: [], activeFile: null, permState: 'unknown',
      isLoading: false, error: null, onOpenCreateDialog, onBind: vi.fn(), onUnbind: vi.fn(),
      onOpenFile: vi.fn(), onCreateFolder: vi.fn(), onDeleteFile: vi.fn(), onRenameFile: vi.fn(),
      onDeleteFolder: vi.fn(), onRenameFolder: vi.fn(), onRequestPermission: vi.fn(),
    })); });
    const button = [...container.querySelectorAll('button')].find(node => node.textContent === 'import.link');
    expect(button).toBeDefined();
    act(() => button!.click());
    expect(onOpenCreateDialog).toHaveBeenCalledWith('');
  });

  it('restores media and resolves legacy platform and target IDs to visible platforms', async () => {
    vi.mocked(loadDraft).mockResolvedValue(draft);
    await act(async () => { root.render(createElement(Editor, { enabled: true })); });
    expect(restore).toHaveBeenCalledWith({
      ...draft, selectedPlatformIds: ['substack-note'], selectedTargets: { 'substack-note': target },
    });
  });
  it('discards a late browser draft after the editor switches to a project', async () => {
    let finish!: (draft: DraftContent) => void;
    vi.mocked(loadDraft).mockReturnValue(new Promise(resolve => { finish = resolve; }));
    await act(async () => { root.render(createElement(Editor, { enabled: true })); });
    await act(async () => { root.render(createElement(Editor, { enabled: false })); });
    await act(async () => { finish(draft); });
    expect(restore).not.toHaveBeenCalled();
  });
});
