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

const CHINESE_PLATFORM_IDS = new Set([
  'weibo',
  'weibo-article',
  'xiaohongshu',
  'douban',
  'okjike',
  'zsxq-post',
  'zsxq-article',
  'toutiao',
  'toutiao-article',
  'juejin-post',
  'juejin-article',
  'xiaoheihe',
  'wechat-post',
  'wechat',
  'bilibili-post',
  'bilibili',
  'zhihu',
  'baijiahao-post',
  'baijiahao-article',
  'csdn',
  'sohu',
  'sspai',
]);

export const usePlatforms = (): PlatformConfig[] =>
  useMemo(
    () =>
      allPlatformConfigs
        .filter((platform) => !HIDDEN_PLATFORM_IDS.has(platform.id))
        .sort((a, b) => {
          const aIsChinese = CHINESE_PLATFORM_IDS.has(a.id);
          const bIsChinese = CHINESE_PLATFORM_IDS.has(b.id);
          if (aIsChinese === bIsChinese) return 0;
          return aIsChinese ? 1 : -1;
        }),
    []
  );
