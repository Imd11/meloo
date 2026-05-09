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

  it('renders the app tagline as an Aceternity-style launch badge', () => {
    const taglineIndex = source.indexOf("t('app.tagline')");
    const taglineStyleStart = source.lastIndexOf('<span style={{', taglineIndex);
    const taglineStyleEnd = source.indexOf("}}>", taglineStyleStart);
    const taglineStyle = source.slice(taglineStyleStart, taglineStyleEnd);
    const taglineMarkupEnd = source.indexOf('{/* Right actions */}', taglineIndex);
    const taglineMarkup = source.slice(taglineStyleStart, taglineMarkupEnd);

    expect(taglineStyle).toContain("position: 'relative'");
    expect(taglineStyle).toContain("gap: 7");
    expect(taglineStyle).toContain("overflow: 'hidden'");
    expect(taglineStyle).toContain("color: 'var(--tagline-badge-fg)'");
    expect(taglineStyle).toContain("border: '2px solid var(--tagline-badge-border)'");
    expect(taglineStyle).toContain("background: 'var(--tagline-badge-bg)'");
    expect(taglineStyle).toContain("boxShadow: 'var(--tagline-badge-shadow)'");
    expect(taglineMarkup).toContain('>✨</span>');
    expect(taglineMarkup).not.toContain('>↗</span>');
    expect(taglineMarkup).toContain('aria-hidden="true"');
    expect(taglineMarkup).toContain("bottom: 0");
    expect(taglineMarkup).toContain("background: 'var(--tagline-badge-light)'");
    expect(taglineMarkup).toContain("boxShadow: 'var(--tagline-badge-light-shadow)'");
  });

  it('uses a light segmented tabs style in the create content modal', () => {
    const tabButtonIndex = source.indexOf('const tabButton = (tabMode: CreateContentMode');
    const tabButtonEnd = source.indexOf('};', tabButtonIndex);
    const tabButtonSource = source.slice(tabButtonIndex, tabButtonEnd);
    const tabListIndex = source.indexOf('{tabButton(', tabButtonEnd);
    const tabListStart = source.lastIndexOf('<div style={{', tabListIndex);
    const tabListSource = source.slice(tabListStart, tabListIndex);

    expect(tabListSource).toContain("background: 'color-mix(in srgb, var(--c-elevated) 82%, var(--c-surface) 18%)'");
    expect(tabButtonSource).toContain("background: selected ? 'var(--c-surface)' : 'transparent'");
    expect(tabButtonSource).toContain("color: selected ? 'var(--c-fg)' : 'var(--c-fg-muted)'");
    expect(tabButtonSource).toContain("boxShadow: selected ? '0 1px 6px var(--c-shadow-sm)' : 'none'");
    expect(tabButtonSource).not.toContain("background: selected ? 'var(--c-fg)'");
  });

  it('lets the sync button open the distribution gallery before variants finish generating', () => {
    const disabledIndex = source.indexOf('const syncButtonDisabled');
    const disabledEnd = source.indexOf(';', disabledIndex);
    const disabledSource = source.slice(disabledIndex, disabledEnd);
    const handleSyncIndex = source.indexOf('const handleSync = () => {');
    const handleSyncEnd = source.indexOf('};', handleSyncIndex);
    const handleSyncSource = source.slice(handleSyncIndex, handleSyncEnd);

    expect(disabledSource).toContain('!canSync');
    expect(disabledSource).not.toContain('allSelectedPlatformsHaveVariants');
    expect(source).not.toContain('const allSelectedPlatformsHaveVariants');
    expect(handleSyncSource).toContain('setGalleryOpen(true)');
    expect(handleSyncSource).not.toContain('variants.size > 0');
    expect(source).not.toContain('const getPlatformJobContentType');
  });
});
