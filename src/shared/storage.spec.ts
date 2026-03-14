import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadSelectedPlatforms, saveSelectedPlatforms, loadAutoPublish, saveAutoPublish } from './storage';

const mockStorage: Record<string, unknown> = {};

vi.stubGlobal('chrome', {
  storage: {
    local: {
      get: vi.fn((keys: string[]) =>
        Promise.resolve(
          Object.fromEntries(keys.filter((k) => k in mockStorage).map((k) => [k, mockStorage[k]]))
        )
      ),
      set: vi.fn((items: Record<string, unknown>) => {
        Object.assign(mockStorage, items);
        return Promise.resolve();
      }),
    },
  },
});

describe('storage', () => {
  beforeEach(() => {
    Object.keys(mockStorage).forEach((k) => delete mockStorage[k]);
  });

  it('returns empty array when no platforms saved', async () => {
    const result = await loadSelectedPlatforms();
    expect(result).toEqual([]);
  });

  it('saves and loads selected platforms', async () => {
    await saveSelectedPlatforms(['weibo', 'twitter']);
    const result = await loadSelectedPlatforms();
    expect(result).toEqual(['weibo', 'twitter']);
  });

  it('returns false for autoPublish by default', async () => {
    const result = await loadAutoPublish();
    expect(result).toBe(false);
  });

  it('saves and loads autoPublish', async () => {
    await saveAutoPublish(true);
    const result = await loadAutoPublish();
    expect(result).toBe(true);
  });
});
