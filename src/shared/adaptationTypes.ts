import type { ContentType, PlatformTargetSelection } from './types';

// ============================================================================
// Enums & Simple Types
// ============================================================================

export type ContentFormatTier = 'rich' | 'structured' | 'plain';

export type TitleStyle = 'soft' | 'informative' | 'punchy' | 'professional';

export type OpeningMode = 'none' | 'summary' | 'hook' | 'thesis';

export type TextLength = 'short' | 'medium' | 'long';

export type HeadingDensity = 'none' | 'sparse' | 'normal';

export type CtaStrength = 'none' | 'soft' | 'medium' | 'strong';

export type TagStyle = 'topic' | 'keyword' | 'conversational';

export type PlatformVariantStatus =
  | 'idle'
  | 'generating'
  | 'ready'
  | 'warning'
  | 'blocked'
  | 'stale'
  | 'edited'
  | 'locked'
  | 'skipped';

export type GenerationSource = 'rules' | 'llm' | 'hybrid';

// ============================================================================
// Complex Interfaces
// ============================================================================

export interface ToneProfile {
  readonly formality: number;    // 0-100
  readonly warmth: number;       // 0-100
  readonly authority: number;    // 0-100
  readonly directness: number;   // 0-100
}

export interface PlatformAdaptationProfile {
  readonly archetypeId: string;
  readonly formatTier: ContentFormatTier;
  readonly title: {
    readonly required: boolean;
    readonly maxLength?: number;
    readonly style: TitleStyle;
  };
  readonly opening: {
    readonly mode: OpeningMode;
    readonly length: TextLength;
  };
  readonly body: {
    readonly compressionRatio: number;   // 0-1
    readonly paragraphLength: TextLength;
    readonly headingDensity: HeadingDensity;
    readonly preserveList: boolean;
    readonly preserveQuote: boolean;
    readonly preserveCodeBlock: boolean;
  };
  readonly tone: ToneProfile;
  readonly tags: {
    readonly enabled: boolean;
    readonly count: number;
    readonly placement: 'none' | 'start' | 'end';
    readonly style: TagStyle;
  };
  readonly cta: {
    readonly strength: CtaStrength;
    readonly placement: 'none' | 'end' | 'inline';
  };
  readonly fields: {
    readonly needsSummary: boolean;
    readonly needsCover: boolean;
    readonly needsDescription: boolean;
  };
}

export interface PlatformVariantIssue {
  readonly level: 'warning' | 'blocked';
  readonly code:
    | 'title_missing'
    | 'title_too_long'
    | 'content_too_long'
    | 'summary_missing'
    | 'cover_missing'
    | 'field_mapping_failed'
    | 'stale_locked_variant'
    | 'platform_unavailable';
  readonly message: string;
}

export interface PlatformVariant {
  readonly platformId: string;
  readonly sourceVersion: number;
  readonly status: PlatformVariantStatus;
  readonly generatedFrom: GenerationSource;
  readonly title?: string;
  readonly summary?: string;
  readonly body: string;
  readonly tags: readonly string[];
  readonly cta?: string;
  readonly coverImageDataUrl?: string;
  readonly imageDataUrls: readonly string[];
  readonly target?: PlatformTargetSelection;
  readonly issues: readonly PlatformVariantIssue[];
  readonly editedAt?: number;
  readonly lockedAt?: number;
  readonly updatedAt: number;
}

export interface CanonicalDraft {
  readonly id: string;
  readonly sourceVersion: number;
  readonly contentType: ContentType;
  readonly title?: string;
  readonly content: string;
  readonly coverImageDataUrl?: string;
  readonly imageDataUrls: readonly string[];
  readonly audioDataUrl?: string;
  readonly selectedPlatformIds: readonly string[];
  readonly selectedTargets?: Readonly<Record<string, PlatformTargetSelection>>;
  readonly updatedAt: number;
}

export interface PlatformPublishPayload {
  readonly platformId: string;
  readonly contentType: ContentType;
  readonly title?: string;
  readonly summary?: string;
  readonly body: string;
  readonly tags: readonly string[];
  readonly cta?: string;
  readonly coverImageDataUrl?: string;
  readonly imageDataUrls: readonly string[];
  readonly audioDataUrl?: string;
  readonly target?: PlatformTargetSelection;
  readonly autoPublish: boolean;
}

/** 升级后的 SyncJob 结构（与旧版共存，通过 flag 区分） */
export interface AdaptedSyncJob {
  readonly id: string;
  readonly sourceDraftId: string;
  readonly sourceVersion: number;
  readonly platformPayloads: readonly PlatformPublishPayload[];
  readonly autoPublish: boolean;
}

// ============================================================================
// Intermediate Structures (Pipeline Internal)
// ============================================================================

export interface NormalizedDraft {
  readonly normalizedTitle: string;
  readonly normalizedBlocks: NormalizedBlock[];
  readonly normalizedAssets: NormalizedAsset[];
  readonly detectedTopics: readonly string[];
  readonly detectedLanguage: 'zh' | 'en' | 'mixed';
  readonly estimatedIntent: 'inform' | 'persuade' | 'entertain' | 'explain';
}

export type NormalizedBlock =
  | { type: 'paragraph'; text: string }
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { type: 'list'; ordered: boolean; items: readonly string[] }
  | { type: 'quote'; text: string }
  | { type: 'code'; lang?: string; text: string }
  | { type: 'divider' };

export interface NormalizedAsset {
  readonly type: 'image' | 'audio';
  readonly dataUrl: string;
  readonly alt?: string;
}
