/// <reference types="vite/client" />

import { describe, expect, it } from 'vitest';
import source from './App.tsx?raw';

describe('App content column layout', () => {
  it('keeps the content header outside the editor body scroll area', () => {
    const contentHeadingIndex = source.indexOf("t('section.content')");
    const contentEditorIndex = source.indexOf('<ContentEditor');
    const editorScrollClassIndex = source.indexOf('bodyScrollClassName={editorScroll.scrollbarClassName}');
    const editorScrollHandlerIndex = source.indexOf('onBodyScroll={editorScroll.handleScroll}');

    expect(contentHeadingIndex).toBeGreaterThan(-1);
    expect(contentEditorIndex).toBeGreaterThan(-1);
    expect(editorScrollClassIndex).toBeGreaterThan(-1);
    expect(editorScrollHandlerIndex).toBeGreaterThan(-1);
    expect(contentHeadingIndex).toBeLessThan(contentEditorIndex);
    expect(contentEditorIndex).toBeLessThan(editorScrollClassIndex);
    expect(contentEditorIndex).toBeLessThan(editorScrollHandlerIndex);
  });

  it('moves URL import into the create content modal instead of the content column', () => {
    const contentEditorIndex = source.indexOf('<ContentEditor');
    const createModalIndex = source.lastIndexOf('<CreateContentModal');
    const articleImporterIndex = source.indexOf('<ArticleImporter', createModalIndex);

    expect(contentEditorIndex).toBeGreaterThan(-1);
    expect(articleImporterIndex).toBeGreaterThan(-1);
    expect(createModalIndex).toBeGreaterThan(contentEditorIndex);
    expect(articleImporterIndex).toBeGreaterThan(createModalIndex);
  });

  it('gives the app tagline enough contrast from the ambient background', () => {
    const taglineIndex = source.indexOf("t('app.tagline')");
    const taglineStyleStart = source.lastIndexOf('<span style={{', taglineIndex);
    const taglineStyleEnd = source.indexOf("}}>{t('app.tagline')}</span>", taglineIndex);
    const taglineStyle = source.slice(taglineStyleStart, taglineStyleEnd);

    expect(taglineStyle).toContain("background: 'color-mix");
    expect(taglineStyle).toContain("boxShadow: '0 1px 8px");
    expect(taglineStyle).toContain("color: 'var(--c-fg-muted)'");
  });
});
