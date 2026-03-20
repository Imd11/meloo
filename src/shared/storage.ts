import { STORAGE_KEYS, SYNC_HISTORY_MAX } from './constants';
import type { ContentType, DraftContent, SyncRecord, UserProfile, PlatformTargetSelection } from './types';

const get = async <T>(key: string, fallback: T): Promise<T> => {
  const result = await chrome.storage.local.get([key]);
  return (result[key] as T) ?? fallback;
};

const set = async (key: string, value: unknown): Promise<void> => {
  await chrome.storage.local.set({ [key]: value });
};

export const loadSelectedPlatforms = (): Promise<string[]> =>
  get(STORAGE_KEYS.SELECTED_PLATFORMS, []);

export const saveSelectedPlatforms = (ids: string[]): Promise<void> =>
  set(STORAGE_KEYS.SELECTED_PLATFORMS, ids);

export const loadAutoPublish = (): Promise<boolean> =>
  get(STORAGE_KEYS.AUTO_PUBLISH, false);

export const saveAutoPublish = (value: boolean): Promise<void> =>
  set(STORAGE_KEYS.AUTO_PUBLISH, value);

export const loadDefaultContentType = (): Promise<ContentType> =>
  get(STORAGE_KEYS.DEFAULT_CONTENT_TYPE, 'post');

export const saveDefaultContentType = (value: ContentType): Promise<void> =>
  set(STORAGE_KEYS.DEFAULT_CONTENT_TYPE, value);

export const loadSyncHistory = (): Promise<SyncRecord[]> =>
  get(STORAGE_KEYS.SYNC_HISTORY, []);

export const appendSyncRecord = async (record: SyncRecord): Promise<void> => {
  const history = await loadSyncHistory();
  const updated = [record, ...history].slice(0, SYNC_HISTORY_MAX);
  await set(STORAGE_KEYS.SYNC_HISTORY, updated);
};

export const loadDraft = (): Promise<DraftContent | null> =>
  get(STORAGE_KEYS.DRAFT, null);

export const saveDraft = (draft: DraftContent): Promise<void> =>
  set(STORAGE_KEYS.DRAFT, draft);

export const clearDraft = (): Promise<void> =>
  set(STORAGE_KEYS.DRAFT, null);

export const loadUserProfiles = (): Promise<Record<string, UserProfile>> =>
  get(STORAGE_KEYS.USER_PROFILES, {});

export const saveUserProfiles = (profiles: Record<string, UserProfile>): Promise<void> =>
  set(STORAGE_KEYS.USER_PROFILES, profiles);

export const loadPlatformTargets = (): Promise<Record<string, PlatformTargetSelection>> =>
  get(STORAGE_KEYS.PLATFORM_TARGETS, {});

export const savePlatformTargets = (targets: Record<string, PlatformTargetSelection>): Promise<void> =>
  set(STORAGE_KEYS.PLATFORM_TARGETS, targets);
