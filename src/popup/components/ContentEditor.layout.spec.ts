/// <reference types="vite/client" />

import { describe, expect, it } from 'vitest';
import source from './ContentEditor.tsx?raw';

describe('ContentEditor layout', () => {
  it('keeps the title header outside the scrollable editor body', () => {
    const bodyScrollClassPropIndex = source.indexOf('bodyScrollClassName?: string;');
    const bodyScrollHandlerPropIndex = source.indexOf('onBodyScroll?: React.UIEventHandler<HTMLDivElement>;');
    const titleHeaderIndex = source.indexOf('{showTitle && (');
    const scrollContainerClassIndex = source.indexOf('className={bodyScrollClassName}');
    const scrollContainerHandlerIndex = source.indexOf('onScroll={onBodyScroll}');
    const editorBodyIndex = source.indexOf('{renderEditorBody()}');

    expect(bodyScrollClassPropIndex).toBeGreaterThan(-1);
    expect(bodyScrollHandlerPropIndex).toBeGreaterThan(-1);
    expect(titleHeaderIndex).toBeGreaterThan(-1);
    expect(scrollContainerClassIndex).toBeGreaterThan(-1);
    expect(scrollContainerHandlerIndex).toBeGreaterThan(-1);
    expect(editorBodyIndex).toBeGreaterThan(-1);
    expect(titleHeaderIndex).toBeLessThan(scrollContainerClassIndex);
    expect(scrollContainerClassIndex).toBeLessThan(editorBodyIndex);
    expect(scrollContainerHandlerIndex).toBeLessThan(editorBodyIndex);
  });
});
