/// <reference types="vite/client" />

import { describe, expect, it } from 'vitest';
import source from './App.tsx?raw';

describe('App content column layout', () => {
  it('keeps the content header and importer outside the editor body scroll area', () => {
    const contentHeadingIndex = source.indexOf("t('section.content')");
    const importerIndex = source.indexOf('<ArticleImporter');
    const contentEditorIndex = source.indexOf('<ContentEditor');
    const editorScrollClassIndex = source.indexOf('bodyScrollClassName={editorScroll.scrollbarClassName}');
    const editorScrollHandlerIndex = source.indexOf('onBodyScroll={editorScroll.handleScroll}');

    expect(contentHeadingIndex).toBeGreaterThan(-1);
    expect(importerIndex).toBeGreaterThan(-1);
    expect(contentEditorIndex).toBeGreaterThan(-1);
    expect(editorScrollClassIndex).toBeGreaterThan(-1);
    expect(editorScrollHandlerIndex).toBeGreaterThan(-1);
    expect(contentHeadingIndex).toBeLessThan(contentEditorIndex);
    expect(importerIndex).toBeLessThan(contentEditorIndex);
    expect(contentEditorIndex).toBeLessThan(editorScrollClassIndex);
    expect(contentEditorIndex).toBeLessThan(editorScrollHandlerIndex);
  });
});
