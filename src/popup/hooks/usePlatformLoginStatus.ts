import { useState, useEffect, useCallback } from 'react';
import type { PlatformConfig } from '@/shared/types';
import { allPlatformConfigs } from '@/platforms/configs';

export type LoginStatus = 'connected' | 'disconnected' | 'checking';

/**
 * Check if the user has cookies for a given platform domain.
 * Having cookies is a reasonable heuristic for being logged in.
 */
const checkPlatformLogin = async (config: PlatformConfig): Promise<boolean> => {
  try {
    const cookies = await chrome.cookies.getAll({ domain: config.cookieDomain });
    // Most platforms set session cookies when logged in
    // Having >2 cookies is a reasonable signal
    return cookies.length > 2;
  } catch {
    return false;
  }
};

export const usePlatformLoginStatus = (): {
  statuses: Map<string, LoginStatus>;
  refresh: () => void;
} => {
  const [statuses, setStatuses] = useState<Map<string, LoginStatus>>(new Map());

  const refresh = useCallback(() => {
    // Set all to checking
    const initial = new Map<string, LoginStatus>();
    for (const config of allPlatformConfigs) {
      initial.set(config.id, 'checking');
    }
    setStatuses(initial);

    // Check each platform
    for (const config of allPlatformConfigs) {
      void checkPlatformLogin(config).then((loggedIn) => {
        setStatuses((prev) => {
          const next = new Map(prev);
          next.set(config.id, loggedIn ? 'connected' : 'disconnected');
          return next;
        });
      });
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { statuses, refresh };
};
