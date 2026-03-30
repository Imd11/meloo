import { useState, useEffect } from 'react';
import type { LoginStatus } from './usePlatformLoginStatus';
import type { UserProfile } from '@/shared/types';
import { PROFILE_CACHE_TTL_MS } from '@/shared/constants';
import { loadUserProfiles, saveUserProfiles } from '@/shared/storage';
import { profileFetchers } from '../profileFetchers';

/**
 * Resolves a shared fetcher key for platforms that share the same account.
 * e.g. 'juejin-post' and 'juejin-article' both map to 'juejin-post'.
 */
// Platforms sharing the same account reuse one network request + one cache entry.
// Secondary ID → Primary ID (primary is what gets fetched and cached).
const SHARED_FETCHER_KEY: Record<string, string> = {
  'juejin-article': 'juejin-post',
  'bilibili-post': 'bilibili',
  'weibo-article': 'weibo',
  'toutiao-article': 'toutiao',
  'zsxq-post': 'zsxq-article',
  'baijiahao-post': 'baijiahao-article',
  'substack-note': 'substack-article',
  threads: 'instagram',
};

const resolveKey = (id: string): string => SHARED_FETCHER_KEY[id] ?? id;

export const useUserProfiles = (
  loginStatuses: Map<string, LoginStatus>,
): Map<string, UserProfile> => {
  const [profiles, setProfiles] = useState<Map<string, UserProfile>>(new Map());

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      // 1. Load cache immediately
      const cached = await loadUserProfiles();
      if (cancelled) return;

      const initial = new Map<string, UserProfile>();
      for (const [id, profile] of Object.entries(cached)) {
        initial.set(id, profile);
      }
      setProfiles(initial);

      // 2. Determine which platforms need fetching
      const now = Date.now();
      const toFetch = new Set<string>();

      for (const [id, status] of loginStatuses) {
        if (status !== 'connected') continue;
        if (!profileFetchers[id]) continue;

        const key = resolveKey(id);
        if (toFetch.has(key)) continue; // already queued via shared key

        const existing = cached[key];
        if (existing && now - existing.fetchedAt < PROFILE_CACHE_TTL_MS) continue;

        toFetch.add(key);
      }

      if (toFetch.size === 0) return;

      // 3. Fetch all in parallel
      const entries = [...toFetch].map(async (key) => {
        const fetcher = profileFetchers[key];
        if (!fetcher) return null;
        try {
          const result = await fetcher();
          if (!result) return null;
          return [key, { ...result, fetchedAt: Date.now() } as UserProfile] as const;
        } catch {
          return null;
        }
      });

      const results = await Promise.allSettled(entries);
      if (cancelled) return;

      const updated = { ...cached };
      let hasChanges = false;

      for (const result of results) {
        if (result.status !== 'fulfilled' || !result.value) continue;
        const [key, profile] = result.value;
        updated[key] = profile;
        hasChanges = true;
      }

      if (!hasChanges) return;

      // 4. Save and update state
      await saveUserProfiles(updated);
      if (cancelled) return;

      const next = new Map<string, UserProfile>();
      for (const [id, profile] of Object.entries(updated)) {
        next.set(id, profile);
      }
      setProfiles(next);
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [loginStatuses]);

  // Resolve shared keys: juejin-article gets juejin-post's profile
  const resolved = new Map(profiles);
  for (const [id, key] of Object.entries(SHARED_FETCHER_KEY)) {
    const profile = profiles.get(key);
    if (profile) resolved.set(id, profile);
  }

  return resolved;
};
