import { describe, it, expect, beforeEach } from 'vitest';
import { PlatformRegistry } from './registry';
import type { PlatformConfig } from '@/shared/types';

const mockConfig: PlatformConfig = {
  id: 'test-platform',
  name: 'Test Platform',
  icon: 'test.png',
  publishUrl: 'https://test.com/publish',
  cookieDomain: '.test.com',
  contentTypes: ['post'],
  selectors: { contentArea: '#content', submitButton: '#submit' },
  limits: { textLength: 280 },
  steps: ['fillContent', 'submit'],
};

describe('PlatformRegistry', () => {
  let registry: PlatformRegistry;

  beforeEach(() => {
    registry = new PlatformRegistry();
  });

  it('registers and retrieves a platform', () => {
    registry.register(mockConfig);
    const platform = registry.get('test-platform');
    expect(platform?.config).toEqual(mockConfig);
  });

  it('returns undefined for unknown platform', () => {
    expect(registry.get('unknown')).toBeUndefined();
  });

  it('lists all registered platforms', () => {
    registry.register(mockConfig);
    const all = registry.getAll();
    expect(all).toHaveLength(1);
    expect(all[0].config.id).toBe('test-platform');
  });

  it('filters platforms by content type', () => {
    registry.register(mockConfig);
    registry.register({ ...mockConfig, id: 'article-platform', contentTypes: ['article'] });
    const posts = registry.getByContentType('post');
    expect(posts).toHaveLength(1);
    expect(posts[0].config.id).toBe('test-platform');
  });

  it('throws on duplicate registration', () => {
    registry.register(mockConfig);
    expect(() => registry.register(mockConfig)).toThrow('already registered');
  });
});
