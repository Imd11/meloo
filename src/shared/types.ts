/** Content types supported by the extension */
export type ContentType = 'post' | 'article' | 'podcast';

/** Steps the executor can perform on a platform's publish page */
export type PublishStep =
  | 'fillContent'
  | 'fillTitle'
  | 'uploadImages'
  | 'uploadAudio'
  | 'setTags'
  | 'submit';

/** CSS selectors for a platform's publish page elements */
export interface PlatformSelectors {
  readonly contentArea: string;
  readonly titleInput?: string;
  readonly submitButton: string;
  readonly imageUpload?: string;
  readonly audioUpload?: string;
  readonly loginIndicator?: string;
}

/** Content limits for a platform */
export interface PlatformLimits {
  readonly textLength: number;
  readonly imageCount?: number;
  readonly imageMaxSizeBytes?: number;
  readonly audioMaxSizeBytes?: number;
}

/** Wait condition before interacting with the page */
export interface WaitCondition {
  readonly selector: string;
  readonly timeoutMs: number;
}

/** Declarative configuration for a platform */
export interface PlatformConfig {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly publishUrl: string;
  readonly cookieDomain: string;
  readonly contentTypes: readonly ContentType[];
  readonly selectors: PlatformSelectors;
  readonly limits: PlatformLimits;
  readonly steps: readonly PublishStep[];
  readonly waitCondition?: WaitCondition;
}

/** Status of a single platform sync operation */
export type PlatformSyncStatus =
  | { readonly state: 'pending' }
  | { readonly state: 'checking' }
  | { readonly state: 'publishing' }
  | { readonly state: 'success'; readonly url?: string }
  | { readonly state: 'failed'; readonly error: string }
  | { readonly state: 'skipped'; readonly reason: 'not_logged_in' | 'unsupported_content_type' };

/** Overall sync job */
export interface SyncJob {
  readonly id: string;
  readonly contentType: ContentType;
  readonly title?: string;
  readonly content: string;
  readonly imageDataUrls: readonly string[];
  readonly audioDataUrl?: string;
  readonly platformIds: readonly string[];
  readonly autoPublish: boolean;
}

/** A single sync history record */
export interface SyncRecord {
  readonly id: string;
  readonly timestamp: number;
  readonly contentType: ContentType;
  readonly title?: string;
  readonly contentPreview: string;
  readonly results: ReadonlyArray<{
    readonly platformId: string;
    readonly status: 'success' | 'failed' | 'skipped';
    readonly error?: string;
    readonly url?: string;
  }>;
}

/** Draft auto-saved content */
export interface DraftContent {
  readonly contentType: ContentType;
  readonly title?: string;
  readonly content: string;
  readonly imageDataUrls: readonly string[];
  readonly audioDataUrl?: string;
  readonly selectedPlatformIds: readonly string[];
  readonly savedAt: number;
}
