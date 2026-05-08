import { describe, it, expect } from 'vitest';
import { allPlatformConfigs } from './index';

describe('platform configs', () => {
  it('has all expected platforms registered', () => {
    expect(allPlatformConfigs).toHaveLength(36);
  });

  it('all configs have unique ids', () => {
    const ids = allPlatformConfigs.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(allPlatformConfigs)('$id has required fields', (config) => {
    expect(config.id).toBeTruthy();
    expect(config.name).toBeTruthy();
    expect(config.publishUrl).toMatch(/^https?:\/\//);
    expect(config.cookieDomain).toBeTruthy();
    expect(config.cookieDomain.startsWith('.')).toBe(true);
    expect(config.contentTypes.length).toBeGreaterThan(0);
    expect(config.selectors.contentArea).toBeTruthy();
    expect(config.selectors.submitButton).toBeTruthy();
    expect(config.limits.textLength).toBeGreaterThan(0);
    expect(config.steps.length).toBeGreaterThan(0);
  });

  it('article platforms require titleInput', () => {
    const articles = allPlatformConfigs.filter((c) => c.contentTypes.includes('article'));
    articles.forEach((c) => {
      expect(c.selectors.titleInput).toBeTruthy();
    });
  });

  it.each(['facebook', 'instagram'])('%s can reuse an existing signed-in tab', (platformId) => {
    const config = allPlatformConfigs.find((c) => c.id === platformId);
    expect(config?.execution?.preserveReusableTab).toBe(true);
    expect(config?.tabReuseUrlPatterns?.length).toBeGreaterThan(0);
  });
});
