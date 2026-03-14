import type { PlatformConfig } from '@/shared/types';

/**
 * Custom adapter methods for complex platforms.
 * All methods are optional — the default executor handles simple platforms via config alone.
 */
export interface PlatformAdapterOverrides {
  fillContent?(config: PlatformConfig, content: string, title?: string): Promise<void>;
  uploadMedia?(config: PlatformConfig, imageDataUrls: string[], audioDataUrl?: string): Promise<void>;
  submit?(config: PlatformConfig): Promise<void>;
  checkLoginStatus?(config: PlatformConfig): Promise<boolean>;
}

/** A registered platform = config + optional adapter overrides */
export interface RegisteredPlatform {
  readonly config: PlatformConfig;
  readonly overrides?: PlatformAdapterOverrides;
}
