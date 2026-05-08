import { describe, expect, it } from 'vitest';
import { allPlatformConfigs } from '@/platforms/configs';
import { getPlatformAIContext } from './platformAIContext';

describe('platform AI contexts', () => {
  it('defines an AI context for every registered platform', () => {
    const missing = allPlatformConfigs
      .map((config) => config.id)
      .filter((platformId) => !getPlatformAIContext(platformId));

    expect(missing).toEqual([]);
  });

  it('gives Facebook and Instagram dedicated social contexts', () => {
    expect(getPlatformAIContext('facebook')?.archetype).toBe('social-feed');
    expect(getPlatformAIContext('instagram')?.archetype).toBe('visual-caption');
  });

  it('marks title-input platforms as title-required for AI output', () => {
    const mismatches = allPlatformConfigs
      .filter((config) => Boolean(config.selectors.titleInput))
      .filter((config) => getPlatformAIContext(config.id)?.adaptation.titleRequired !== true)
      .map((config) => config.id);

    expect(mismatches).toEqual([]);
  });

  it('copies platform image limits into the AI structure context', () => {
    const mismatches = allPlatformConfigs
      .filter((config) => typeof config.limits.imageCount === 'number')
      .filter((config) => getPlatformAIContext(config.id)?.structure.maxImages !== config.limits.imageCount)
      .map((config) => config.id);

    expect(mismatches).toEqual([]);
  });
});
