import { useState, useEffect, useCallback } from 'react';
import type { PlatformConfig } from '@/shared/types';
import { allPlatformConfigs } from '@/platforms/configs';
import { fetchBrunchStoryProfile, fetchNaverBlogProfile } from '../profileFetchers';

export type LoginStatus = 'connected' | 'disconnected' | 'checking';

/**
 * Known auth cookie names per platform.
 * These cookies are only set when the user is logged in.
 */
const AUTH_COOKIES: Record<string, readonly string[]> = {
  // ── 动态平台 ──────────────────────────────────────────────────
  weibo: ['SUB'],
  twitter: ['auth_token'],
  xiaohongshu: ['web_session'],
  douban: ['dbcl2'],
  maimai: ['token'],
  linkedin: ['li_at'],
  okjike: ['sid'],
  'zsxq-post': ['zsxq_access_token'],
  'zsxq-article': ['zsxq_access_token'],
  toutiao: ['sso_uid_tt'],
  'juejin-post': ['sessionid'],
  xiaoheihe: ['heybox_id'],
  facebook: ['c_user'],
  threads: ['c_user'],
  bluesky: ['__session'],
  reddit: ['reddit_session'],
  instagram: ['ds_user_id'],
  'wechat-post': ['data_bizuin'], // 微信公众号(图文)
  'bilibili-post': ['SESSDATA'], // B站动态（同 bilibili 域）
  // ── 文章平台 ──────────────────────────────────────────────────
  wechat: ['data_bizuin'],
  zhihu: ['z_c0'],
  'baijiahao-post': ['BDUSS'],
  'baijiahao-article': ['BDUSS'],
  bilibili: ['SESSDATA'],
  'substack-note': ['substack.sid'],
  'substack-article': ['substack.sid'],
  note: ['note_session_v5'],
  'juejin-article': ['sessionid'],
  medium: ['uid'],               // Medium
  csdn: ['UserToken'],           // CSDN
  'toutiao-article': ['sso_uid_tt'],
  sohu: ['SUP'],                 // 搜狐号
  'weibo-article': ['SUB'],      // 微博文章（同 weibo 域）
  sspai: ['jwt-token'],          // 少数派
  wordpress: ['wordpress_logged_in'], // WordPress.com
};

const CUSTOM_LOGIN_CHECKERS: Partial<Record<string, () => Promise<boolean>>> = {
  'brunch-story': async () => {
    const profile = await fetchBrunchStoryProfile();
    return !!profile?.username;
  },
  'naver-blog': async () => {
    const profile = await fetchNaverBlogProfile();
    return !!profile?.username;
  },
};

/**
 * Check if the user is logged in to a platform by looking for
 * known auth cookies. Only returns true if ALL specified auth
 * cookies are present.
 */
const checkPlatformLogin = async (config: PlatformConfig): Promise<boolean> => {
  try {
    const customChecker = CUSTOM_LOGIN_CHECKERS[config.id];
    if (customChecker) return await customChecker();

    const authCookieNames = AUTH_COOKIES[config.id];
    if (!authCookieNames || authCookieNames.length === 0) {
      // No known auth cookies — cannot determine login status
      return false;
    }

    const cookies = await chrome.cookies.getAll({ domain: config.cookieDomain });
    const cookieNames = new Set(cookies.map((c) => c.name));

    // User is logged in only if ALL expected auth cookies exist
    return authCookieNames.every((name) => cookieNames.has(name));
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
