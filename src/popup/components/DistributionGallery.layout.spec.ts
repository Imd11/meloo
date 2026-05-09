/// <reference types="vite/client" />

import { describe, expect, it } from 'vitest';
import source from './DistributionGallery.tsx?raw';

describe('DistributionGallery layout behavior', () => {
  it('keeps selected platforms visible while their generated variants are still pending', () => {
    const sortedIndex = source.indexOf('const sortedPlatformIds = useMemo');
    const sortedEnd = source.indexOf('// 自动聚焦第一个 blocked/warning', sortedIndex);
    const sortedSource = source.slice(sortedIndex, sortedEnd);
    const gridIndex = source.indexOf('{sortedPlatformIds.map((platformId) => {');
    const gridEnd = source.indexOf('{/* Detail Panel */}', gridIndex);
    const gridSource = source.slice(gridIndex, gridEnd);

    expect(sortedSource).toContain('Array.from(selectedSet)');
    expect(sortedSource).not.toContain('Array.from(variants.keys())');
    expect(gridSource).toContain('variant={variant}');
    expect(gridSource).toContain('isPending={!variant}');
    expect(gridSource).not.toContain('if (!variant) return null');
  });
});
