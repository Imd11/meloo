/** Content types supported by the extension */
export type ContentType = 'post' | 'article' | 'podcast';

/** Steps the executor can perform on a platform's publish page */
export type PublishStep =
  | 'fillContent'
  | 'fillTitle'
  | 'uploadCoverImage'
  | 'uploadImages'
  | 'uploadAudio'
  | 'setTags'
  | 'submit';

export type PlatformExecutionMode = 'dom' | 'internal-api' | 'hybrid';

export interface PlatformInternalApiConfig {
  readonly strategy: 'twitterCreatePost' | 'weiboCreatePost' | 'bilibiliCreateDynamic';
  readonly supportsImages?: boolean;
}

export interface PlatformTargetOption {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
}

export interface PlatformTargetSelection {
  readonly id: string;
  readonly label: string;
}

export interface PlatformTargetConfig {
  readonly required: boolean;
  readonly placeholder: string;
  readonly fetchKey: 'zsxq' | 'reddit';
}

/** CSS selectors for a platform's publish page elements */
export interface PlatformSelectors {
  readonly contentArea: string;
  readonly titleInput?: string;
  readonly submitButton: string;
  readonly coverImageUpload?: string;
  readonly imageUpload?: string;
  readonly audioUpload?: string;
  readonly loginIndicator?: string;
  /** Element to click before the compose UI becomes visible (e.g. "Start a post" button) */
  readonly preClickTrigger?: string;
  /**
   * CSS selector for an element that appears after a successful publish
   * (e.g. a success toast or confirmation banner).
   * When present, the orchestrator waits for this element before marking success.
   * If absent, URL-change detection is used as a universal fallback.
   */
  readonly successIndicator?: string;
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
  /** Choose how the submit action should be triggered on the publish page. */
  readonly submitMode?: 'scripted' | 'nativeForeground';
  /** Optional platform-specific submit confirmation probe for faster success detection. */
  readonly successProbe?: 'twitterCreatePost' | 'weiboCreatePost';
  /** Optional platform-specific success confirmation timeout. */
  readonly successTimeoutMs?: number;
  /** When true, skip the slower DOM confirmation fallback after fast submit probing. */
  readonly skipSuccessConfirmationFallback?: boolean;
  /** Optional URL patterns for reusing an existing tab instead of cold-opening a new one. */
  readonly tabReuseUrlPatterns?: readonly string[];
  /**
   * Optional: resolve a dynamic segment in the final URL by extracting a value
   * from the page URL after an intermediate navigation.
   *
   * Flow: open publishUrl → wait for load → read tab.url → apply urlPattern →
   *       navigate tab to urlTemplate (with placeholder replaced) → wait for load
   */
  readonly publishUrlResolver?: {
    /** Regex (with one capture group) applied to the tab URL after publishUrl loads */
    readonly urlPattern: string;
    /** Final URL template; the capture group value replaces '{value}' */
    readonly urlTemplate: string;
  };
  readonly execution?: {
    readonly mode: PlatformExecutionMode;
    readonly internalApi?: PlatformInternalApiConfig;
    readonly preserveReusableTab?: boolean;
  };
  readonly targetSelection?: PlatformTargetConfig;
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
  readonly coverImageDataUrl?: string;
  readonly imageDataUrls: readonly string[];
  readonly audioDataUrl?: string;
  readonly platformIds: readonly string[];
  readonly targets?: Readonly<Record<string, PlatformTargetSelection>>;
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

/** Cached user profile for a connected platform */
export interface UserProfile {
  readonly username: string;
  readonly avatarUrl?: string;
  readonly fetchedAt: number;
}

/** Draft auto-saved content */
export interface DraftContent {
  readonly contentType: ContentType;
  readonly title?: string;
  readonly content: string;
  readonly coverImageDataUrl?: string;
  readonly imageDataUrls: readonly string[];
  readonly audioDataUrl?: string;
  readonly selectedPlatformIds: readonly string[];
  readonly selectedTargets?: Readonly<Record<string, PlatformTargetSelection>>;
  readonly savedAt: number;
}
