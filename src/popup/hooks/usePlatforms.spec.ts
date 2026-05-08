import { describe, expect, it } from 'vitest';
import { HIDDEN_PLATFORM_IDS } from './usePlatforms';

describe('visible platform list', () => {
  it('shows Facebook and Instagram in the target picker', () => {
    expect(HIDDEN_PLATFORM_IDS.has('facebook')).toBe(false);
    expect(HIDDEN_PLATFORM_IDS.has('instagram')).toBe(false);
  });
});
