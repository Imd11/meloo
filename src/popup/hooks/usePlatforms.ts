import { useMemo } from 'react';
import type { PlatformConfig } from '@/shared/types';
import { allPlatformConfigs } from '@/platforms/configs';

export const HIDDEN_PLATFORM_IDS = new Set([
  'facebook',
  'instagram',
  'wechat-post',
  'zsxq-post',
  'baijiahao-article',
  'bilibili',
  'wordpress',
]);

export const usePlatforms = (): PlatformConfig[] =>
  useMemo(
    () => allPlatformConfigs.filter((platform) => !HIDDEN_PLATFORM_IDS.has(platform.id)),
    []
  );
