import { useMemo } from 'react';
import type { ContentType, PlatformConfig } from '@/shared/types';
import { allPlatformConfigs } from '@/platforms/configs';

export const usePlatforms = (contentType: ContentType): PlatformConfig[] =>
  useMemo(
    () => allPlatformConfigs.filter((c) => c.contentTypes.includes(contentType)),
    [contentType]
  );
