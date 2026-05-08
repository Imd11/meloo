import { describe, expect, it } from 'vitest';
import usePlatformVariantsSource from './usePlatformVariants.ts?raw';

describe('usePlatformVariants AI integration', () => {
  it('generates platform variants through the AI generator', () => {
    expect(usePlatformVariantsSource).toContain('generatePlatformVariantWithAI');
    expect(usePlatformVariantsSource).toContain('Promise.all');
    expect(usePlatformVariantsSource).not.toContain("import { generateAllVariants }");
  });

  it('uses a stable selected-platform dependency key instead of spreading platform ids', () => {
    expect(usePlatformVariantsSource).toContain('selectedPlatformKey');
    expect(usePlatformVariantsSource).not.toContain('...options.selectedPlatformIds');
  });
});
