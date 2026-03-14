import type { PlatformConfig, PlatformSyncStatus, SyncJob } from './types';

/** Messages from Popup → Background */
export type PopupToBackgroundMessage =
  | { readonly type: 'sync:start'; readonly job: SyncJob }
  | { readonly type: 'sync:cancel' }
  | { readonly type: 'sync:status-request' };

/** Messages from Background → Popup */
export type BackgroundToPopupMessage =
  | {
      readonly type: 'sync:status-update';
      readonly platformId: string;
      readonly status: PlatformSyncStatus;
    }
  | { readonly type: 'sync:complete' };

/** Messages from Background → Content Script */
export type BackgroundToContentMessage = {
  readonly type: 'execute';
  readonly config: PlatformConfig;
  readonly job: Pick<SyncJob, 'contentType' | 'title' | 'content' | 'imageDataUrls' | 'audioDataUrl' | 'autoPublish'>;
};

/** Messages from Content Script → Background */
export type ContentToBackgroundMessage =
  | { readonly type: 'execute:success'; readonly url?: string }
  | { readonly type: 'execute:failed'; readonly error: string }
  | { readonly type: 'execute:login-required' };
