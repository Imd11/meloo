import { PlatformRegistry } from './registry';
import { allPlatformConfigs } from './configs';

export const registry = new PlatformRegistry();

export const initPlatforms = (): void => {
  for (const config of allPlatformConfigs) {
    registry.register(config);
  }
};
