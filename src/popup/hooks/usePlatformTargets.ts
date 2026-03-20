import { useEffect, useState } from 'react';
import type { LoginStatus } from './usePlatformLoginStatus';
import type { PlatformTargetOption } from '@/shared/types';
import { allPlatformConfigs } from '@/platforms/configs';
import { targetFetchers } from '../targetFetchers';

export const usePlatformTargets = (
  loginStatuses: Map<string, LoginStatus>,
  selectedPlatformIds: readonly string[],
): {
  targetOptions: Map<string, PlatformTargetOption[]>;
  loadingTargets: Set<string>;
  refreshTargets: (platformId?: string) => void;
} => {
  const [targetOptions, setTargetOptions] = useState<Map<string, PlatformTargetOption[]>>(new Map());
  const [loadingTargets, setLoadingTargets] = useState<Set<string>>(new Set());
  const [refreshKey, setRefreshKey] = useState(0);

  const refreshTargets = (platformId?: string) => {
    if (!platformId) {
      setTargetOptions(new Map());
      setRefreshKey((value) => value + 1);
      return;
    }
    setTargetOptions((prev) => {
      const next = new Map(prev);
      next.delete(platformId);
      return next;
    });
    setRefreshKey((value) => value + 1);
  };

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      const eligiblePlatforms = allPlatformConfigs.filter((config) =>
        selectedPlatformIds.includes(config.id)
        && !!config.targetSelection
        && loginStatuses.get(config.id) === 'connected',
      );

      for (const platform of eligiblePlatforms) {
        if (targetOptions.has(platform.id)) continue;
        const fetchKey = platform.targetSelection?.fetchKey;
        if (!fetchKey) continue;

        setLoadingTargets((prev) => new Set(prev).add(platform.id));

        try {
          const options = await targetFetchers[fetchKey]();
          if (cancelled) return;
          setTargetOptions((prev) => {
            const next = new Map(prev);
            next.set(platform.id, options);
            return next;
          });
        } catch {
          if (cancelled) return;
          setTargetOptions((prev) => {
            const next = new Map(prev);
            next.set(platform.id, []);
            return next;
          });
        } finally {
          if (!cancelled) {
            setLoadingTargets((prev) => {
              const next = new Set(prev);
              next.delete(platform.id);
              return next;
            });
          }
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [loginStatuses, selectedPlatformIds, targetOptions, refreshKey]);

  return { targetOptions, loadingTargets, refreshTargets };
};
