interface ProfileResult {
  username: string;
  avatarUrl?: string;
}

type ProfileFetcher = () => Promise<ProfileResult | null>;

// ── Helpers ───────────────────────────────────────────────────────────────

const json = async (url: string, init?: RequestInit): Promise<unknown> => {
  try {
    const res = await fetch(url, { credentials: 'include', ...init });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
};

const html = async (url: string): Promise<string | null> => {
  try {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) return null;
    return res.text();
  } catch {
    return null;
  }
};

const toHttps = (url?: string): string | undefined =>
  url ? url.replace(/^http:\/\//, 'https://') : undefined;

/**
 * Ask the background service worker to fetch an image as a base64 data URL.
 * This bypasses CDN hotlink protection — CDNs like sinaimg.cn block requests
 * from chrome-extension:// origin but allow requests with a valid Referer.
 * The background context can set arbitrary request headers.
 */
const proxyImage = (url: string | undefined, referer?: string): Promise<string | undefined> => {
  if (!url) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { type: 'profile:fetch-image', url, referer },
      (dataUrl: string | null | undefined) => {
        if (chrome.runtime.lastError) { resolve(undefined); return; }
        resolve(typeof dataUrl === 'string' ? dataUrl : undefined);
      },
    );
  });
};

// ── Platform fetchers ─────────────────────────────────────────────────────

const fetchBilibili: ProfileFetcher = async () => {
  const data = await json('https://api.bilibili.com/x/web-interface/nav') as {
    data?: { uname?: string; face?: string };
  } | null;
  if (!data?.data?.uname) return null;
  return {
    username: data.data.uname,
    avatarUrl: await proxyImage(toHttps(data.data.face), 'https://www.bilibili.com/'),
  };
};

const fetchZhihu: ProfileFetcher = async () => {
  const data = await json('https://www.zhihu.com/api/v4/me') as {
    name?: string; avatar_url?: string;
  } | null;
  if (!data?.name) return null;
  return {
    username: data.name,
    avatarUrl: await proxyImage(toHttps(data.avatar_url), 'https://www.zhihu.com/'),
  };
};

const fetchReddit: ProfileFetcher = async () => {
  const data = await json('https://www.reddit.com/api/me.json') as {
    data?: { name?: string; icon_img?: string; snoovatar_img?: string };
  } | null;
  if (!data?.data?.name) return null;
  const raw = data.data.snoovatar_img || data.data.icon_img?.split('?')[0];
  return {
    username: data.data.name,
    avatarUrl: await proxyImage(toHttps(raw), 'https://www.reddit.com/'),
  };
};

const fetchJuejin: ProfileFetcher = async () => {
  const data = await json('https://api.juejin.cn/user_api/v1/user/get', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  }) as { data?: { user_name?: string; avatar_large?: string } } | null;
  if (!data?.data?.user_name) return null;
  return {
    username: data.data.user_name,
    avatarUrl: await proxyImage(toHttps(data.data.avatar_large), 'https://juejin.cn/'),
  };
};

const fetchXueqiu: ProfileFetcher = async () => {
  // user_timeline response nests user info under .user; support both shapes for safety
  const data = await json(
    'https://xueqiu.com/v4/statuses/user_timeline.json?page=1&count=1',
  ) as {
    user?: { screen_name?: string; profile_image_url?: string };
    screen_name?: string; profile_image_url?: string;
  } | null;
  const screenName = data?.user?.screen_name ?? data?.screen_name;
  const profileImageUrl = data?.user?.profile_image_url ?? data?.profile_image_url;
  if (!screenName) return null;
  return {
    username: screenName,
    avatarUrl: await proxyImage(toHttps(profileImageUrl), 'https://xueqiu.com/'),
  };
};

const fetchWeibo: ProfileFetcher = async () => {
  // .weibo.com cookies (SUB) are sent to weibo.com but NOT to m.weibo.cn (different TLD).
  // Fetch weibo.com homepage and extract uid from $CONFIG bootstrap data.
  const page = await html('https://weibo.com/');
  if (!page) return null;

  const uidMatch = page.match(/\$CONFIG\['uid'\]\s*=\s*'(\d+)'/);
  const nickMatch = page.match(/\$CONFIG\['nick'\]\s*=\s*'([^']+)'/);
  if (!nickMatch) return null;

  // If uid available, call API for HD avatar
  if (uidMatch) {
    const profile = await json(`https://weibo.com/ajax/profile/info?uid=${uidMatch[1]}`) as {
      data?: { user?: { screen_name?: string; avatar_hd?: string; avatar_large?: string } };
    } | null;
    const u = profile?.data?.user;
    if (u?.screen_name) {
      return {
        username: u.screen_name,
        avatarUrl: await proxyImage(toHttps(u.avatar_hd ?? u.avatar_large), 'https://weibo.com/'),
      };
    }
  }

  const avatarMatch = page.match(/\$CONFIG\['avatar_large'\]\s*=\s*'([^']+)'/);
  return {
    username: nickMatch[1],
    avatarUrl: await proxyImage(toHttps(avatarMatch?.[1]), 'https://weibo.com/'),
  };
};

// X's public web client bearer token
const X_BEARER =
  'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';

const fetchTwitter: ProfileFetcher = async () => {
  // Get all cookies and search for ct0 — domain field varies (.x.com vs x.com)
  const allCookies = await chrome.cookies.getAll({ url: 'https://x.com/' });
  const ct0 = allCookies.find((c) => c.name === 'ct0')?.value;
  if (!ct0) return null;

  // Try account/settings.json first (lighter, no bearer needed for screen_name)
  const settings = await json('https://x.com/i/api/1.1/account/settings.json', {
    headers: {
      Authorization: `Bearer ${X_BEARER}`,
      'x-csrf-token': ct0,
      'x-twitter-active-user': 'yes',
      'x-twitter-auth-type': 'OAuth2Session',
      'x-twitter-client-language': 'en',
    },
  }) as { screen_name?: string } | null;
  const screenName = settings?.screen_name;
  if (!screenName) return null;

  // Fetch full profile to get avatar
  const profile = await json(
    `https://x.com/i/api/1.1/users/show.json?screen_name=${encodeURIComponent(screenName)}`,
    {
      headers: {
        Authorization: `Bearer ${X_BEARER}`,
        'x-csrf-token': ct0,
        'x-twitter-active-user': 'yes',
        'x-twitter-auth-type': 'OAuth2Session',
        'x-twitter-client-language': 'en',
      },
    },
  ) as { profile_image_url_https?: string } | null;

  const rawAvatar = profile?.profile_image_url_https?.replace('_normal', '_400x400');
  return {
    username: `@${screenName}`,
    avatarUrl: await proxyImage(rawAvatar, 'https://x.com/'),
  };
};

const fetchDouban: ProfileFetcher = async () => {
  const page = await html('https://www.douban.com/mine/');
  if (!page) return null;
  const titleMatch =
    page.match(/<title[^>]*>\s*([^<\-–—(（]+?)(?:的豆瓣|的个人主页|\s*[-–—(（])/) ||
    page.match(/<title[^>]*>\s*(.+?)\s*<\/title>/);
  if (!titleMatch) return null;
  let username = titleMatch[1].trim().replace(/\s*(的豆瓣|的个人主页|豆瓣)\s*$/, '').trim();
  if (!username || username === '豆瓣') return null;
  const avatarMatch =
    page.match(/<img[^>]+class="[^"]*\bavatar\b[^"]*"[^>]+src="([^"]+)"/) ||
    page.match(/<img[^>]+src="([^"]+)"[^>]+class="[^"]*\bavatar\b[^"]*"/);
  return {
    username,
    avatarUrl: await proxyImage(toHttps(avatarMatch?.[1]), 'https://www.douban.com/'),
  };
};

const fetchLinkedIn: ProfileFetcher = async () => {
  // Use URL-based lookup to avoid domain field mismatch (.linkedin.com vs linkedin.com)
  const cookies = await chrome.cookies.getAll({ url: 'https://www.linkedin.com/' });
  const jsessionid = cookies.find((c) => c.name === 'JSESSIONID')?.value;
  if (!jsessionid) return null;
  const data = await json('https://www.linkedin.com/voyager/api/me', {
    headers: { 'csrf-token': jsessionid.replace(/"/g, '') },
  }) as {
    miniProfile?: {
      firstName?: string; lastName?: string;
      picture?: {
        'com.linkedin.common.VectorImage'?: {
          rootUrl?: string;
          artifacts?: Array<{ fileIdentifyingUrlPathSegment?: string }>;
        };
      };
    };
  } | null;
  if (!data?.miniProfile?.firstName) return null;
  const name = `${data.miniProfile.firstName} ${data.miniProfile.lastName ?? ''}`.trim();
  const pic = data.miniProfile.picture?.['com.linkedin.common.VectorImage'];
  const rawAvatar =
    pic?.rootUrl && pic.artifacts?.[0]?.fileIdentifyingUrlPathSegment
      ? toHttps(pic.rootUrl + pic.artifacts[0].fileIdentifyingUrlPathSegment)
      : undefined;
  return {
    username: name,
    avatarUrl: await proxyImage(rawAvatar, 'https://www.linkedin.com/'),
  };
};

const fetchXiaohongshu: ProfileFetcher = async () => {
  // Try selfinfo API (may work from extension context with cookies)
  const data = await json('https://edith.xiaohongshu.com/api/sns/web/v1/user/selfinfo') as {
    success?: boolean;
    data?: { basic_info?: { nickname?: string; imageb?: string; images?: string } };
  } | null;
  const info = data?.data?.basic_info;
  if (data?.success && info?.nickname) {
    return {
      username: info.nickname,
      avatarUrl: await proxyImage(toHttps(info.imageb ?? info.images), 'https://www.xiaohongshu.com/'),
    };
  }

  // Fallback: creator platform API (less strict on signatures)
  const creator = await json(
    'https://creator.xiaohongshu.com/api/galaxy/creator/home/personal_info',
    { headers: { Referer: 'https://creator.xiaohongshu.com/creator/home' } },
  ) as {
    code?: number;
    data?: { nickname?: string; head_image?: string };
  } | null;
  if (creator?.data?.nickname) {
    return {
      username: creator.data.nickname,
      avatarUrl: await proxyImage(toHttps(creator.data.head_image), 'https://creator.xiaohongshu.com/'),
    };
  }

  // Fallback: scrape creator homepage HTML
  const page = await html('https://creator.xiaohongshu.com/creator/homepage');
  if (!page) return null;
  const nickMatch = page.match(/"nickname"\s*:\s*"([^"]+)"/);
  const avatarMatch =
    page.match(/"imageb"\s*:\s*"([^"]+)"/) ||
    page.match(/"avatar"\s*:\s*"([^"]+)"/);
  if (!nickMatch) return null;
  return {
    username: nickMatch[1],
    avatarUrl: await proxyImage(toHttps(avatarMatch?.[1]), 'https://creator.xiaohongshu.com/'),
  };
};

const fetchToutiao: ProfileFetcher = async () => {
  // Try newer API endpoint first
  const media = await json('https://mp.toutiao.com/mp/agw/media/get_media_info') as {
    data?: { user?: { screen_name?: string; https_avatar_url?: string; avatar_url?: string } };
  } | null;
  const mu = media?.data?.user;
  if (mu?.screen_name) {
    return {
      username: mu.screen_name,
      avatarUrl: await proxyImage(toHttps(mu.https_avatar_url ?? mu.avatar_url), 'https://mp.toutiao.com/'),
    };
  }

  // Fallback: old endpoint
  const data = await json('https://mp.toutiao.com/get_info/') as Record<string, unknown> | null;
  if (!data) return null;
  type UserInfo = { name?: string; avatar_url?: string };
  const ui =
    (data['user_info'] as UserInfo | undefined) ??
    (data['data'] as UserInfo | undefined);
  if (!ui?.name) return null;
  return {
    username: ui.name,
    avatarUrl: await proxyImage(toHttps(ui.avatar_url), 'https://mp.toutiao.com/'),
  };
};

const fetchWechat: ProfileFetcher = async () => {
  const page = await html('https://mp.weixin.qq.com/');
  if (!page) return null;
  const nickMatch =
    page.match(/["']nick_name["']\s*:\s*["']([^"']+)["']/) ||
    page.match(/var\s+nick_name\s*=\s*["']([^"']+)["']/) ||
    page.match(/nickName["']\s*:\s*["']([^"']+)["']/) ||
    page.match(/id="js_profile_account_name"[^>]*>\s*([^<\s][^<]*?)\s*<\//);
  if (!nickMatch) return null;
  const avatarMatch =
    page.match(/["']round_head_img["']\s*:\s*["']([^"']+)["']/) ||
    page.match(/["']head_img["']\s*:\s*["']([^"']+)["']/);
  return {
    username: nickMatch[1].trim(),
    avatarUrl: await proxyImage(toHttps(avatarMatch?.[1]), 'https://mp.weixin.qq.com/'),
  };
};

const fetchBaijiahao: ProfileFetcher = async () => {
  // Try JSON API first
  const api = await json('https://baijiahao.baidu.com/builderinner/api/content/user/info') as {
    errno?: number;
    data?: { name?: string; avatar?: string; headUrl?: string };
  } | null;
  if (api?.data?.name) {
    return {
      username: api.data.name,
      avatarUrl: await proxyImage(toHttps(api.data.avatar ?? api.data.headUrl), 'https://baijiahao.baidu.com/'),
    };
  }

  // Fallback: HTML scraping (SPA may embed initial state)
  const page = await html('https://baijiahao.baidu.com/builder/rc/profile');
  if (!page) return null;
  const nickMatch =
    page.match(/"name"\s*:\s*"([^"]{2,40})"/) ||
    page.match(/"nickname"\s*:\s*"([^"]{2,40})"/);
  const avatarMatch =
    page.match(/"avatar"\s*:\s*"(https?:[^"]+)"/) ||
    page.match(/"headUrl"\s*:\s*"(https?:[^"]+)"/);
  if (!nickMatch) return null;
  return {
    username: nickMatch[1],
    avatarUrl: await proxyImage(toHttps(avatarMatch?.[1]), 'https://baijiahao.baidu.com/'),
  };
};

const fetchInstagram: ProfileFetcher = async () => {
  const data = await json(
    'https://www.instagram.com/api/v1/accounts/current_user/?edit=true',
    { headers: { 'x-ig-app-id': '936619743392459' } },
  ) as { user?: { username?: string; full_name?: string; profile_pic_url?: string } } | null;
  if (!data?.user) return null;
  const name = data.user.full_name || data.user.username;
  if (!name) return null;
  return {
    username: name,
    avatarUrl: await proxyImage(data.user.profile_pic_url, 'https://www.instagram.com/'),
  };
};

const fetchSubstack: ProfileFetcher = async () => {
  const data = await json('https://substack.com/api/v1/subscriber/profile') as {
    name?: string; photo_url?: string;
  } | null;
  if (!data?.name) return null;
  return {
    username: data.name,
    avatarUrl: await proxyImage(data.photo_url, 'https://substack.com/'),
  };
};

const fetchFacebook: ProfileFetcher = async () => {
  const page = await html('https://www.facebook.com/');
  if (!page) return null;
  // Facebook embeds user info in a JSON blob within script tags
  const nameMatch = page.match(/"name":"([^"]{2,60})","is_verified"/);
  const avatarMatch = page.match(/"uri":"(https:\/\/[^"]+\/profile_picture[^"]+)"/);
  if (!nameMatch) return null;
  return {
    username: nameMatch[1],
    avatarUrl: avatarMatch?.[1]
      ? await proxyImage(avatarMatch[1], 'https://www.facebook.com/')
      : undefined,
  };
};

const fetchOkjike: ProfileFetcher = async () => {
  // Okjike's public API is GraphQL; the old REST endpoint is no longer valid
  const data = await json('https://web-api.okjike.com/api/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      operationName: 'GetMyProfile',
      variables: {},
      query: 'query GetMyProfile { myProfile { screenName avatarImage { thumbnailUrl picUrl } } }',
    }),
  }) as {
    data?: {
      myProfile?: {
        screenName?: string;
        avatarImage?: { thumbnailUrl?: string; picUrl?: string };
      };
    };
  } | null;
  const profile = data?.data?.myProfile;
  if (!profile?.screenName) return null;
  const avatarUrl = profile.avatarImage?.picUrl ?? profile.avatarImage?.thumbnailUrl;
  return {
    username: profile.screenName,
    avatarUrl: await proxyImage(avatarUrl, 'https://web.okjike.com/'),
  };
};

const fetchZsxq: ProfileFetcher = async () => {
  // Read zsxq_access_token from cookies — no need for an open tab
  const cookies = await chrome.cookies.getAll({ url: 'https://wx.zsxq.com/' });
  const token = cookies.find((c) => c.name === 'zsxq_access_token')?.value;

  const headers: Record<string, string> = {
    Origin: 'https://wx.zsxq.com',
    Referer: 'https://wx.zsxq.com/',
  };
  if (token) headers['Authorization'] = token;

  // Try v3 API first, fallback to v2
  const v3 = await json('https://api.zsxq.com/v3/users/self', { headers }) as {
    succeeded?: boolean;
    resp_data?: { user?: { name?: string; avatar_url?: string } };
  } | null;
  if (v3?.succeeded && v3.resp_data?.user?.name) {
    return {
      username: v3.resp_data.user.name,
      avatarUrl: await proxyImage(v3.resp_data.user.avatar_url, 'https://wx.zsxq.com/'),
    };
  }

  const v2 = await json('https://api.zsxq.com/v2/user/profile', { headers }) as {
    data?: { user?: { name?: string; avatar_url?: string } };
  } | null;
  if (v2?.data?.user?.name) {
    return {
      username: v2.data.user.name,
      avatarUrl: await proxyImage(v2.data.user.avatar_url, 'https://wx.zsxq.com/'),
    };
  }

  return null;
};

const fetchXiaoheihe: ProfileFetcher = async () => {
  const data = await json('https://api.xiaoheihe.cn/v3/account/profile/getSelf') as {
    result?: { nickname?: string; avatar?: string };
  } | null;
  if (!data?.result?.nickname) return null;
  return {
    username: data.result.nickname,
    avatarUrl: await proxyImage(data.result.avatar, 'https://api.xiaoheihe.cn/'),
  };
};

const fetchMaimai: ProfileFetcher = async () => {
  // Try API endpoint first (maimai.cn is SPA, HTML scraping is unreliable)
  const data = await json('https://maimai.cn/sdk/web/account/get') as {
    result?: string;
    data?: { name?: string; avatar?: string; avatarUrl?: string };
  } | null;
  if (data?.data?.name) {
    return {
      username: data.data.name,
      avatarUrl: await proxyImage(toHttps(data.data.avatar ?? data.data.avatarUrl), 'https://maimai.cn/'),
    };
  }

  // Fallback to HTML scraping (SPA may embed initial state)
  const page = await html('https://maimai.cn/web/profile');
  if (!page) return null;
  const nameMatch = page.match(/"name"\s*:\s*"([^"]{2,40})"/) ||
    page.match(/"fullname"\s*:\s*"([^"]{2,40})"/);
  const avatarMatch = page.match(/"avatarUrl"\s*:\s*"(https?:[^"]+)"/);
  if (!nameMatch) return null;
  return {
    username: nameMatch[1],
    avatarUrl: await proxyImage(toHttps(avatarMatch?.[1]), 'https://maimai.cn/'),
  };
};

// ── Registry ──────────────────────────────────────────────────────────────

/**
 * Maps platform IDs to their profile fetchers.
 * Platforms sharing the same account point to the same fetcher function.
 * Cache deduplication is handled in useUserProfiles via SHARED_FETCHER_KEY.
 */
export const profileFetchers: Record<string, ProfileFetcher> = {
  // Bilibili (动态 + 专栏 share same account)
  bilibili: fetchBilibili,
  'bilibili-post': fetchBilibili,
  // Zhihu (专栏 + 想法 share same account)
  zhihu: fetchZhihu,
  'zhihu-thought': fetchZhihu,
  // Reddit
  reddit: fetchReddit,
  // Juejin (沸点 + 文章 share same account)
  'juejin-post': fetchJuejin,
  'juejin-article': fetchJuejin,
  // Xueqiu
  xueqiu: fetchXueqiu,
  // Weibo (微博 + 文章 share same account)
  weibo: fetchWeibo,
  'weibo-article': fetchWeibo,
  // Twitter / X
  twitter: fetchTwitter,
  // Douban
  douban: fetchDouban,
  // LinkedIn
  linkedin: fetchLinkedIn,
  // Xiaohongshu
  xiaohongshu: fetchXiaohongshu,
  // Toutiao (微头条 + 头条号文章 share same account)
  toutiao: fetchToutiao,
  'toutiao-article': fetchToutiao,
  // WeChat Official Account
  wechat: fetchWechat,
  // Baijiahao
  baijiahao: fetchBaijiahao,
  // Instagram + Threads (same Meta account)
  instagram: fetchInstagram,
  threads: fetchInstagram,
  // Substack
  substack: fetchSubstack,
  // Facebook
  facebook: fetchFacebook,
  // Okjike
  okjike: fetchOkjike,
  // Zsxq
  zsxq: fetchZsxq,
  // Xiaoheihe
  xiaoheihe: fetchXiaoheihe,
  // Maimai
  maimai: fetchMaimai,
};
