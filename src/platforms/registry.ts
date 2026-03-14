import type { ContentType, PlatformConfig } from '@/shared/types';
import type { PlatformAdapterOverrides, RegisteredPlatform } from './types';

export class PlatformRegistry {
  private readonly platforms = new Map<string, RegisteredPlatform>();

  register(config: PlatformConfig, overrides?: PlatformAdapterOverrides): void {
    if (this.platforms.has(config.id)) {
      throw new Error(`Platform "${config.id}" already registered`);
    }
    this.platforms.set(config.id, { config, overrides });
  }

  get(id: string): RegisteredPlatform | undefined {
    return this.platforms.get(id);
  }

  getAll(): RegisteredPlatform[] {
    return Array.from(this.platforms.values());
  }

  getByContentType(type: ContentType): RegisteredPlatform[] {
    return this.getAll().filter((p) => p.config.contentTypes.includes(type));
  }
}
