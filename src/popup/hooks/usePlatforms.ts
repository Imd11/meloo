import { useMemo } from 'react';
import type { PlatformConfig } from '@/shared/types';
import { allPlatformConfigs } from '@/platforms/configs';

export const usePlatforms = (): PlatformConfig[] =>
  useMemo(
    () => allPlatformConfigs,
    []
  );
