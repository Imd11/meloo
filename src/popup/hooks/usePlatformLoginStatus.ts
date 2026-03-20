import { useState, useEffect, useCallback } from 'react';
import type { PlatformConfig } from '@/shared/types';
import { allPlatformConfigs } from '@/platforms/configs';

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
  xueqiu: ['xq_a_token'],
  maimai: ['token'],
  linkedin: ['li_at'],
  okjike: ['sid'],
  zsxq: ['zsxq_access_token'],
  toutiao: ['sso_uid_tt'],
  'juejin-post': ['sessionid'],
  xiaoheihe: ['heybox_id'],
  facebook: ['c_user'],
  threads: ['c_user'],
  bluesky: ['__session'],
  reddit: ['reddit_session'],
  instagram: ['ds_user_id'],
  channels: ['wxuin'],           // 视频号
  'wechat-post': ['data_bizuin'], // 微信公众号(图文)
  'zhihu-thought': ['z_c0'],    // 知乎·想法（同 zhihu 域）
  douyin: ['sessionid'],         // 抖音
  kuaishou: ['userId'],          // 快手
  'bilibili-post': ['SESSDATA'], // B站动态（同 bilibili 域）
  // ── 文章平台 ──────────────────────────────────────────────────
  wechat: ['data_bizuin'],
  zhihu: ['z_c0'],
  baijiahao: ['BDUSS'],
  bilibili: ['SESSDATA'],
  dedao: ['_d_token'],
  substack: ['substack.sid'],
  note: ['note_session_v5'],
  'juejin-article': ['sessionid'],
  medium: ['uid'],               // Medium
  jianshu: ['remember_user_token'],
  csdn: ['UserToken'],           // CSDN
  'toutiao-article': ['sso_uid_tt'],
  penguin: ['uin'],              // 企鹅号（QQ 平台）
  netease: ['unb'],              // 网易号
  sohu: ['SUP'],                 // 搜狐号
  'weibo-article': ['SUB'],      // 微博文章（同 weibo 域）
  tonghuashun: ['v'],            // 同花顺
  caifuhao: ['uidal'],           // 财富号（东方财富）
  '51cto': ['rememberMe'],       // 51CTO
  infoq: ['infoq_user_id'],      // InfoQ
  segmentfault: ['PHPSESSID'],   // 思否
  oschina: ['oscid'],            // OSChina 开源中国
  aliyun: ['login_aliyunid_ticket'], // 阿里云开发者
  sspai: ['jwt-token'],          // 少数派
  woshipm: ['auth_uid'],         // 人人都是产品经理
  smzdm: ['smzdm_user_id'],      // 什么值得买
  wordpress: ['wordpress_logged_in'], // WordPress.com
  meipian: ['token'],            // 美篇
  yidianzixun: ['uid'],          // 一点资讯
  dayuhao: ['_tbwind'],          // 大鱼号（UC）
  kuaichuanhao: ['sessionid'],   // 快传号
  dingdianhao: ['sessionid'],    // 顶端号
  chejia: ['UID'],               // 车家号（汽车之家）
};

/**
 * Check if the user is logged in to a platform by looking for
 * known auth cookies. Only returns true if ALL specified auth
 * cookies are present.
 */
const checkPlatformLogin = async (config: PlatformConfig): Promise<boolean> => {
  try {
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
