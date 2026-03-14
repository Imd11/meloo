export const STORAGE_KEYS = {
  SELECTED_PLATFORMS: 'selectedPlatforms',
  AUTO_PUBLISH: 'autoPublish',
  DEFAULT_CONTENT_TYPE: 'defaultContentType',
  SYNC_HISTORY: 'syncHistory',
  DRAFT: 'draftContent',
} as const;

export const SYNC_HISTORY_MAX = 100;
export const DEFAULT_WAIT_TIMEOUT_MS = 10_000;
export const TAB_SETTLE_DELAY_MS = 2_000;
