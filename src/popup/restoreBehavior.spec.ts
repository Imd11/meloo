/// <reference types="vite/client" />

import { describe, expect, it } from 'vitest';
import appSource from './App.tsx?raw';
import fileTreeDbSource from './lib/fileTreeDb.ts?raw';
import useFileTreeSource from './hooks/useFileTree.ts?raw';

describe('startup restore behavior', () => {
  it('does not restore the global browser draft into the project editor', () => {
    expect(appSource).not.toContain('useDraftRestore');
  });

  it('persists the last opened local file path with the bound directory handle', () => {
    expect(fileTreeDbSource).toContain("LAST_ACTIVE_FILE_PATH_KEY = 'last_active_file_path'");
    expect(fileTreeDbSource).toContain('saveLastActiveFilePath');
    expect(fileTreeDbSource).toContain('loadLastActiveFilePath');
    expect(fileTreeDbSource).toContain('clearLastActiveFilePath');
    expect(fileTreeDbSource).toContain('tx.objectStore(STORE).delete(LAST_ACTIVE_FILE_PATH_KEY)');
  });

  it('restores the last opened file after the directory snapshot loads', () => {
    const loadPathIndex = useFileTreeSource.indexOf('loadLastActiveFilePath()');
    const findEntryIndex = useFileTreeSource.indexOf('snapshot.files.find((entry) => entry.name === lastActiveFilePath)');
    const restoreIndex = useFileTreeSource.indexOf('await restoreFileEntry(lastActiveEntry)');

    expect(loadPathIndex).toBeGreaterThan(-1);
    expect(findEntryIndex).toBeGreaterThan(loadPathIndex);
    expect(restoreIndex).toBeGreaterThan(findEntryIndex);
  });

  it('remembers imported markdown documents as the last opened local file', () => {
    const createDocumentIndex = useFileTreeSource.indexOf('const createMarkdownDocument = useCallback');
    const createDocumentSaveIndex = useFileTreeSource.indexOf('void saveLastActiveFilePath(entry.name);', createDocumentIndex);

    expect(createDocumentIndex).toBeGreaterThan(-1);
    expect(createDocumentSaveIndex).toBeGreaterThan(createDocumentIndex);
  });
});
