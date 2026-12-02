import type { PlatformConfig, PlatformSyncStatus, SyncJob } from './types';
import type { AdaptedSyncJob, PlatformPublishPayload } from './adaptationTypes';

/** Messages from Popup → Background */
export type PopupToBackgroundMessage =
  | { readonly type: 'sync:start'; readonly job: SyncJob }
  | { readonly type: 'sync:start-adapted'; readonly adaptedJob: AdaptedSyncJob }
  | { readonly type: 'sync:cancel' }
  | { readonly type: 'sync:status-request' }
  | {
      readonly type: 'external:fetch';
      readonly url: string;
      readonly init?: {
        readonly method?: string;
        readonly headers?: Record<string, string>;
        readonly body?: string;
        readonly timeoutMs?: number;
      };
    }
  /** Fetch an image URL via background to bypass CDN hotlink protection */
  | { readonly type: 'profile:fetch-image'; readonly url: string; readonly referer?: string };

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
  readonly job: Pick<SyncJob, 'contentType' | 'title' | 'content' | 'coverImageDataUrl' | 'imageDataUrls' | 'audioDataUrl' | 'autoPublish'>;
};

/** Messages from Content Script → Background */
export type ContentToBackgroundMessage =
  | { readonly type: 'execute:success'; readonly url?: string }
  | { readonly type: 'execute:failed'; readonly error: string }
  | { readonly type: 'execute:login-required' }
  | { readonly type: 'content:ready' };
