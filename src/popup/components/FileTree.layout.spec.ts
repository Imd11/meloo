/// <reference types="vite/client" />

import { describe, expect, it } from 'vitest';
import source from './FileTree.tsx?raw';

describe('FileTree indentation layout', () => {
  it('indents the whole tree row so nested folder chevrons move with their level', () => {
    expect(source).toContain('const treeIndentPx = 16;');
    expect(source).toContain('paddingLeft: rowHorizontalPaddingPx + depth * treeIndentPx');
    expect(source).not.toContain('paddingLeft: depth * 16');
  });

  it('reserves the folder toggle slot for files so same-level icons align', () => {
    expect(source).toContain('aria-hidden="true"');
    expect(source).toContain('width: folderToggleSlotPx');
  });

  it('opens a create content dialog from the new file button instead of injecting an inline file form', () => {
    expect(source).toContain('onOpenCreateDialog');
    expect(source).toContain('onClick={() => onOpenCreateDialog(selectedFolderPath)}');
    expect(source).not.toContain("setCreateMode('file')");
    expect(source).not.toContain("createMode === 'file'");
  });
});
