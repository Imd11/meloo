import { marked } from 'marked';
import type { SyncJob, PlatformConfig, SyncRecord, PublishStep } from '@/shared/types';
import type { ContentToBackgroundMessage, BackgroundToContentMessage } from '@/shared/messages';
import { allPlatformConfigs } from '@/platforms/configs';
import {
  openTabAndWait,
  closeTab,
  activateTabAndFocusWindow,
  waitForTabLoadComplete,
  pickReusableTab,
} from './tabManager';
import { StatusTracker } from './statusTracker';
import { appendSyncRecord, loadUserProfiles } from '@/shared/storage';

const tracker = new StatusTracker();
let cancelled = false;
export const getTracker = (): StatusTracker => tracker;
type MainWorldArticleFillResult = {
  titleFilled: boolean;
  bodyFilled: boolean;
};

const jobHasMedia = (job: SyncJob): boolean =>
  Boolean(job.coverImageDataUrl || job.audioDataUrl || job.imageDataUrls.length > 0);

const stripMarkdownToPlainText = (content: string): string => {
  return content
    .replace(/\r\n/g, '\n')
    .replace(/^```[\s\S]*?^```$/gm, (block) =>
      block
        .replace(/^```[^\n]*\n?/, '')
        .replace(/\n?```$/, '')
    )
    .replace(/^~~~[\s\S]*?^~~~$/gm, (block) =>
      block
        .replace(/^~~~[^\n]*\n?/, '')
        .replace(/\n?~~~$/, '')
    )
    .replace(/^>\s?/gm, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^(\s*)[-*+]\s+/gm, '$1• ')
    .replace(/^(\s*)(\d+)\.\s+/gm, '$1$2. ')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/_([^_\n]+)_/g, '$1')
    .replace(/^---+$/gm, '')
    .replace(/^\*\*\*+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

const getPlatformTextContent = (
  platformId: string,
  rawContent: string,
  contentType: SyncJob['contentType'],
): string => {
  if (contentType === 'post' && platformId === 'okjike') {
    return stripMarkdownToPlainText(rawContent);
  }

  return rawContent;
};

const isZsxqPostPlatform = (platformId: string): boolean => platformId === 'zsxq-post';
const isZsxqArticlePlatform = (platformId: string): boolean => platformId === 'zsxq-article';
const isZsxqPlatform = (platformId: string): boolean =>
  isZsxqPostPlatform(platformId) || isZsxqArticlePlatform(platformId);

const isBaijiahaoPostPlatform = (platformId: string): boolean => platformId === 'baijiahao-post';
const isBaijiahaoArticlePlatform = (platformId: string): boolean => platformId === 'baijiahao-article';

const isSubstackNotePlatform = (platformId: string): boolean => platformId === 'substack-note';
const isSubstackArticlePlatform = (platformId: string): boolean => platformId === 'substack-article';
const isSubstackPlatform = (platformId: string): boolean =>
  isSubstackNotePlatform(platformId) || isSubstackArticlePlatform(platformId);

const shouldAttemptInternalApiFirst = (config: PlatformConfig, job: SyncJob): boolean => {
  const mode = config.execution?.mode;
  if (!mode || mode === 'dom') return false;
  const internalApi = config.execution?.internalApi;
  if (!internalApi) return false;
  if (!job.autoPublish) return false;
  if (jobHasMedia(job) && !internalApi.supportsImages) return false;
  return true;
};

const shouldPreopenTab = (config: PlatformConfig, job: SyncJob): boolean => {
  if (config.execution?.preserveReusableTab) return false;
  if (!shouldAttemptInternalApiFirst(config, job)) return true;
  return config.execution?.mode === 'dom';
};

const isTransientFrameError = (error: unknown): boolean => {
  const message = String(error);
  return (
    (message.includes('Frame with ID') && message.includes('was removed')) ||
    message.includes('No frame with id') ||
    message.includes('No tab with id') ||
    message.includes('The tab was closed') ||
    message.includes('Cannot access contents of the page')
  );
};

const executeMainWorldWithRetry = async <T>(
  tabId: number,
  func: (...args: any[]) => T | Promise<T>,
  args: any[] = [],
  retries = 2,
): Promise<Awaited<T> | undefined> => {
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const [result] = await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func,
        args,
      });
      return result?.result as Awaited<T> | undefined;
    } catch (error) {
      if (!isTransientFrameError(error) || attempt === retries) {
        throw error;
      }

      try {
        await waitForTabLoadComplete(tabId, 5_000);
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  return undefined;
};


const injectContentScriptWithRetry = async (
  tabId: number,
  retries = 2,
): Promise<void> => {
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['scripts/content.js'],
      });
      return;
    } catch (error) {
      if (!isTransientFrameError(error) || attempt === retries) {
        throw error;
      }

      try {
        await waitForTabLoadComplete(tabId, 5_000);
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
};

const ensureAvailableTab = async (
  tabId: number | undefined,
  config: PlatformConfig,
): Promise<number> => {
  if (tabId !== undefined) {
    try {
      await chrome.tabs.get(tabId);
      return tabId;
    } catch {
      // Fall through to reopen/reuse below.
    }
  }

  if (config.execution?.preserveReusableTab) {
    const reusableTab = await pickReusableTab(config.tabReuseUrlPatterns);
    if (reusableTab?.id) return reusableTab.id;
  }

  return openTabAndWait(config.publishUrl, false, config.tabReuseUrlPatterns);
};

const navigateTabWithRecovery = async (
  tabId: number | undefined,
  url: string,
  config: PlatformConfig,
  loadTimeoutMs = 8_000,
): Promise<number> => {
  let resolvedTabId = await ensureAvailableTab(tabId, config);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await chrome.tabs.update(resolvedTabId, { url });
      try {
        await waitForTabLoadComplete(resolvedTabId, loadTimeoutMs);
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
      return resolvedTabId;
    } catch (error) {
      if (!isTransientFrameError(error) || attempt === 1) {
        throw error;
      }
      resolvedTabId = await ensureAvailableTab(undefined, config);
    }
  }

  return resolvedTabId;
};

const RESERVED_NAVER_BLOG_PATHS = new Set([
  '',
  'PostWriteForm.naver',
  'PostList.naver',
  'BlogHome.naver',
  'MyBlog.naver',
  'SectionPostView.naver',
  'ProxyBlog.naver',
  'GoBlog.naver',
  'GoBlogWrite.naver',
  'post',
  'blogpeople',
]);

const sanitizeNaverBlogId = (value?: string | null): string | undefined => {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return undefined;
  if (!/^[A-Za-z0-9._-]+$/.test(trimmed)) return undefined;
  if (RESERVED_NAVER_BLOG_PATHS.has(trimmed)) return undefined;
  return trimmed;
};

const buildNaverBlogWriteUrl = (blogId: string): string =>
  `https://blog.naver.com/${encodeURIComponent(blogId)}/postwrite`;

const scoreNaverBlogTab = (url?: string): number => {
  if (!url) return -1;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (host === 'blog.naver.com') {
      const pathname = parsed.pathname.replace(/^\/+/, '');
      if (/^[A-Za-z0-9._-]+\/postwrite$/i.test(pathname)) return 5;
      if (/^[A-Za-z0-9._-]+\/?$/i.test(pathname)) return 4;
      if (/^PostWriteForm\.naver$/i.test(pathname) && parsed.searchParams.get('blogId')) return 3;
      return 1;
    }
    if (host.endsWith('.blog.me')) return 2;
  } catch {
    return -1;
  }
  return -1;
};

const extractNaverBlogIdFromUrl = (rawUrl?: string): string | undefined => {
  if (!rawUrl) return undefined;

  try {
    const url = new URL(rawUrl);
    const fromQuery = sanitizeNaverBlogId(url.searchParams.get('blogId'));
    if (fromQuery) return fromQuery;

    const host = url.hostname.toLowerCase();
    if (host === 'blog.naver.com') {
      const firstSegment = sanitizeNaverBlogId(
        decodeURIComponent(url.pathname.replace(/^\/+/, '').split('/')[0] ?? ''),
      );
      if (firstSegment) return firstSegment;
    }

    if (host.endsWith('.blog.me')) {
      const subdomain = sanitizeNaverBlogId(host.replace(/\.blog\.me$/i, ''));
      if (subdomain) return subdomain;
    }
  } catch {
    return undefined;
  }

  return undefined;
};

const resolveNaverBlogWriteUrl = async (tabId: number): Promise<string | undefined> => {
  const currentTab = await chrome.tabs.get(tabId).catch(() => null);
  const directCurrentId = extractNaverBlogIdFromUrl(currentTab?.url);
  if (directCurrentId) {
    return buildNaverBlogWriteUrl(directCurrentId);
  }

  try {
    const cachedProfiles = await loadUserProfiles();
    const cachedBlogId = sanitizeNaverBlogId(cachedProfiles['naver-blog']?.username);
    if (cachedBlogId) {
      return buildNaverBlogWriteUrl(cachedBlogId);
    }
  } catch {
    // Ignore storage read failures and continue resolving from open pages.
  }

  const candidateTabs = await chrome.tabs.query({
    url: ['*://blog.naver.com/*', '*://*.blog.me/*'],
  });

  const sortedCandidateTabs = [...candidateTabs].sort(
    (left, right) => scoreNaverBlogTab(right.url) - scoreNaverBlogTab(left.url),
  );

  for (const tab of sortedCandidateTabs) {
    const blogId = extractNaverBlogIdFromUrl(tab.url);
    if (!blogId) continue;
    return buildNaverBlogWriteUrl(blogId);
  }

  const startedAt = Date.now();
  while (Date.now() - startedAt < 6_000) {
    try {
      const [result] = await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func: mainWorldExtractNaverBlogId,
      });
      const blogId = sanitizeNaverBlogId(typeof result?.result === 'string' ? result.result : '');
      if (blogId) {
        return buildNaverBlogWriteUrl(blogId);
      }
    } catch {
      // Ignore extraction failures and keep polling while the page settles.
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  return undefined;
};

const isSubstackAuthorHost = (url?: string): boolean => {
  if (!url) return false;
  try {
    const host = new URL(url).host;
    return host.endsWith('.substack.com') && host !== 'substack.com';
  } catch {
    return false;
  }
};

const pickSubstackAuthorTab = async (): Promise<number | undefined> => {
  const tabs = await chrome.tabs.query({ url: ['*://*.substack.com/*'] });
  const candidates = tabs.filter((tab) => tab.id && isSubstackAuthorHost(tab.url));
  const preferred =
    candidates.find((tab) => !tab.active && !tab.pinned) ??
    candidates.find((tab) => !tab.active) ??
    candidates.find((tab) => tab.id);
  return preferred?.id;
};

const waitForSubmitProbe = async (
  tabId: number,
  successProbe: PlatformConfig['successProbe'],
  timeoutMs: number,
): Promise<{ status: 'success' | 'error' | 'no_signal'; error?: string } | null> => {
  try {
    if (successProbe === 'twitterCreatePost') {
      const [probeResult] = await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func: mainWorldWaitForTwitterSubmitProbe,
        args: [timeoutMs],
      });
      return probeResult?.result ?? { status: 'no_signal' };
    }

    if (successProbe === 'weiboCreatePost') {
      const [probeResult] = await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func: mainWorldWaitForWeiboSubmitProbe,
        args: [timeoutMs],
      });
      return probeResult?.result ?? { status: 'no_signal' };
    }
  } catch (error) {
    if (isTransientFrameError(error)) {
      return null;
    }
    throw error;
  }

  return null;
};

const waitForPublishConfirmation = async (
  tabId: number,
  config: PlatformConfig,
  submittedText: string,
  timeoutMs: number,
): Promise<boolean> => {
  const startedAt = Date.now();

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const remainingMs = Math.max(1_500, timeoutMs - (Date.now() - startedAt));

    try {
      const [confirmResult] = await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func: mainWorldWaitForSuccess,
        args: [
          config.selectors.successIndicator ?? null,
          config.publishUrl,
          config.selectors.contentArea,
          submittedText,
          config.selectors.submitButton,
          remainingMs,
        ],
      });

      return confirmResult?.result === true;
    } catch (error) {
      if (!isTransientFrameError(error) || attempt === 2) {
        throw error;
      }

      try {
        await waitForTabLoadComplete(tabId, Math.min(remainingMs, 10_000));
      } catch {
        return false;
      }
    }
  }

  return false;
};

/**
 * If the config has a publishUrlResolver, navigate the already-open tab to the
 * resolved final URL and return the new URL. Otherwise return config.publishUrl.
 */
const maybeResolveUrl = async (
  config: PlatformConfig,
  tabId: number,
): Promise<void> => {
  if (config.id === 'naver-blog') {
    const naverWriteUrl = await resolveNaverBlogWriteUrl(tabId);
    if (naverWriteUrl) {
      await chrome.tabs.update(tabId, { url: naverWriteUrl });
      await new Promise<void>((resolve) => {
        const listener = (updatedId: number, info: chrome.tabs.TabChangeInfo) => {
          if (updatedId === tabId && info.status === 'complete') {
            chrome.tabs.onUpdated.removeListener(listener);
            resolve();
          }
        };
        chrome.tabs.onUpdated.addListener(listener);
      });
      return;
    }
  }

  const resolver = config.publishUrlResolver;
  if (!resolver) return;

  const pattern = new RegExp(resolver.urlPattern);
  const start = Date.now();
  let match: RegExpMatchArray | null = null;

  while (Date.now() - start < 8_000) {
    const tab = await chrome.tabs.get(tabId);
    const currentUrl = tab.url ?? '';
    match = currentUrl.match(pattern);
    if (match?.[1]) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  if (!match?.[1]) return; // can't resolve — stay on current page

  const finalUrl = resolver.urlTemplate
    .replace('{value}', match[1])
    .replace('{timestamp}', String(Date.now()));
  await chrome.tabs.update(tabId, { url: finalUrl });
  // Wait for the second navigation to complete
  await new Promise<void>((resolve) => {
    const listener = (updatedId: number, info: chrome.tabs.TabChangeInfo) => {
      if (updatedId === tabId && info.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
};

function mainWorldExtractNaverBlogId(): string | null {
  const reserved = new Set([
    '',
    'PostWriteForm.naver',
    'PostList.naver',
    'BlogHome.naver',
    'MyBlog.naver',
    'SectionPostView.naver',
    'ProxyBlog.naver',
    'GoBlog.naver',
    'GoBlogWrite.naver',
    'post',
    'blogpeople',
  ]);

  const sanitize = (value?: string | null): string | null => {
    const trimmed = (value ?? '').trim();
    if (!trimmed) return null;
    if (!/^[A-Za-z0-9._-]+$/.test(trimmed)) return null;
    if (reserved.has(trimmed)) return null;
    return trimmed;
  };

  const extractFromUrl = (rawUrl?: string | null): string | null => {
    if (!rawUrl) return null;
    try {
      const url = new URL(rawUrl, location.href);
      const fromQuery = sanitize(url.searchParams.get('blogId'));
      if (fromQuery) return fromQuery;

      const host = url.hostname.toLowerCase();
      if (host === 'blog.naver.com') {
        return sanitize(decodeURIComponent(url.pathname.replace(/^\/+/, '').split('/')[0] ?? ''));
      }

      if (host.endsWith('.blog.me')) {
        return sanitize(host.replace(/\.blog\.me$/i, ''));
      }
    } catch {
      return null;
    }

    return null;
  };

  const direct = extractFromUrl(location.href);
  if (direct) return direct;

  const hrefCandidates = Array.from(document.querySelectorAll('a[href]'))
    .map((el) => el.getAttribute('href'))
    .filter((href): href is string => Boolean(href));

  const attributeCandidates = Array.from(document.querySelectorAll('[href], [data-url], [data-href], [onclick]'))
    .flatMap((el) => [
      el.getAttribute('href'),
      el.getAttribute('data-url'),
      el.getAttribute('data-href'),
      el.getAttribute('onclick'),
    ])
    .filter((value): value is string => Boolean(value));

  for (const href of [...hrefCandidates, ...attributeCandidates]) {
    const extracted = extractFromUrl(href);
    if (extracted) return extracted;
  }

  const html = document.documentElement?.innerHTML ?? '';
  const patterns = [
    /[?&]blogId=([A-Za-z0-9._-]+)/i,
    /https?:\/\/blog\.naver\.com\/([A-Za-z0-9._-]+)\/postwrite/i,
    /https?:\/\/blog\.naver\.com\/([A-Za-z0-9._-]+)/i,
    /https?:\/\/([A-Za-z0-9._-]+)\.blog\.me\//i,
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    const extracted = sanitize(match?.[1]);
    if (extracted) return extracted;
  }

  return null;
}

const normalizeMediumEditorUrl = async (platformId: string, tabId: number): Promise<void> => {
  if (platformId !== 'medium') return;

  const tab = await chrome.tabs.get(tabId);
  const currentUrl = tab.url ?? '';
  if (!/^https:\/\/medium\.com\/new-story/i.test(currentUrl)) return;

  const url = new URL(currentUrl);
  if (!url.search && !url.hash) return;

  await chrome.tabs.update(tabId, { url: 'https://medium.com/new-story' });
  await waitForTabLoadComplete(tabId, 10_000);
};

type InternalPublishResult =
  | { status: 'success'; url?: string }
  | { status: 'fallback'; error?: string }
  | { status: 'failed'; error: string };

const publishWeiboViaInternalApi = async (
  tabId: number,
  config: PlatformConfig,
  job: SyncJob,
): Promise<InternalPublishResult> => {
  try {
    const text = job.content.slice(0, config.limits.textLength);

    for (let attempt = 0; attempt < 6; attempt += 1) {
      try {
        const [execResult] = await chrome.scripting.executeScript({
          target: { tabId },
          world: 'MAIN',
          func: mainWorldPublishWeiboPost,
          args: [text],
        });

        const result = execResult?.result as { ok: boolean; url?: string; error?: string } | undefined;
        if (!result) {
          return { status: 'fallback', error: 'Weibo internal publish returned no result' };
        }
        if (!result.ok) {
          return { status: 'fallback', error: result.error || 'Weibo internal publish rejected' };
        }
        return { status: 'success', url: result.url };
      } catch (error) {
        if (!isTransientFrameError(error) && attempt === 5) {
          return { status: 'fallback', error: String(error) };
        }
        if (attempt === 5) {
          return { status: 'fallback', error: String(error) };
        }
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }

    return { status: 'fallback', error: 'Weibo internal publish timed out before page became scriptable' };
  } catch (error) {
    return { status: 'fallback', error: String(error) };
  }
};

const publishBilibiliViaInternalApi = async (
  tabId: number,
  config: PlatformConfig,
  job: SyncJob,
): Promise<InternalPublishResult> => {
  try {
    void tabId;
    const text = job.content.slice(0, config.limits.textLength);
    const limitedImages = [...job.imageDataUrls].slice(0, config.limits.imageCount ?? job.imageDataUrls.length);

    const biliCookies = await chrome.cookies.getAll({ domain: '.bilibili.com' });
    const csrf = biliCookies.find((cookie) => cookie.name === 'bili_jct')?.value;
    if (!csrf) {
      return { status: 'fallback', error: 'Missing bili_jct csrf cookie' };
    }

    const dataUrlToFile = (dataUrl: string, filename: string): File => {
      const [header, data] = dataUrl.split(',');
      const mime = header.match(/:(.*?);/)?.[1] ?? 'application/octet-stream';
      const binary = atob(data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return new File([bytes], filename, { type: mime });
    };

    const fetchJson = async (input: string, init: RequestInit): Promise<any> => {
      const response = await fetch(input, {
        credentials: 'include',
        referrer: 'https://t.bilibili.com/',
        ...init,
      });
      const textBody = await response.text();
      let json: any = null;
      try {
        json = textBody ? JSON.parse(textBody) : null;
      } catch {
        // keep raw text in error path below
      }
      if (!response.ok) {
        throw new Error(json?.message || json?.msg || textBody || `HTTP ${response.status}`);
      }
      return json;
    };

    const pics: Array<{ img_src: string; img_width: number; img_height: number; img_size: number }> = [];
    for (let i = 0; i < limitedImages.length; i += 1) {
      const file = dataUrlToFile(limitedImages[i], `meloo-bilibili-${i}.png`);
      const form = new FormData();
      form.append('file_up', file);
      form.append('category', 'daily');
      form.append('csrf', csrf);

      const uploadJson = await fetchJson('https://api.bilibili.com/x/dynamic/feed/draw/upload_bfs', {
        method: 'POST',
        body: form,
      });

      if (!uploadJson || uploadJson.code !== 0 || !uploadJson.data?.image_url) {
        return { status: 'fallback', error: uploadJson?.message || uploadJson?.msg || 'Bilibili image upload failed' };
      }

      pics.push({
        img_src: uploadJson.data.image_url,
        img_width: Number(uploadJson.data.image_width ?? 0),
        img_height: Number(uploadJson.data.image_height ?? 0),
        img_size: file.size / 1024,
      });
    }

    const dynReq: Record<string, unknown> = {
      content: {
        contents: [{
          biz_id: '',
          raw_text: text,
          type: 1,
        }],
      },
      meta: {
        app_meta: {
          from: 'create.dynamic.web',
          mobi_app: 'web',
        },
      },
      scene: pics.length > 0 ? 2 : 1,
    };

    if (pics.length > 0) {
      dynReq.pics = pics;
    }

    const publishJson = await fetchJson(`https://api.bilibili.com/x/dynamic/feed/create/dyn?csrf=${encodeURIComponent(csrf)}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json;charset=UTF-8',
      },
      body: JSON.stringify({ dyn_req: dynReq }),
    });

    if (!publishJson || publishJson.code !== 0) {
      return { status: 'fallback', error: publishJson?.message || publishJson?.msg || 'Bilibili dynamic publish failed' };
    }

    const dynId = publishJson.data?.dyn_id_str ?? publishJson.data?.dyn_id;
    return {
      status: 'success',
      url: dynId ? `https://t.bilibili.com/${dynId}` : 'https://t.bilibili.com/',
    };
  } catch (error) {
    return { status: 'fallback', error: String(error) };
  }
};

const tryInternalPublish = async (
  platformId: string,
  config: PlatformConfig,
  job: SyncJob,
  tabId?: number,
): Promise<InternalPublishResult> => {
  const internalApi = config.execution?.internalApi;
  if (!internalApi) return { status: 'fallback' };

  tracker.update(platformId, { state: 'publishing' });
  broadcastStatus(platformId);

  switch (internalApi.strategy) {
    case 'weiboCreatePost':
      if (!tabId) return { status: 'fallback', error: 'Weibo internal publish requires a same-origin tab' };
      return publishWeiboViaInternalApi(tabId, config, job);
    case 'bilibiliCreateDynamic':
      if (!tabId) return { status: 'fallback', error: 'Bilibili internal publish requires a same-origin tab' };
      return publishBilibiliViaInternalApi(tabId, config, job);
    default:
      return { status: 'fallback', error: 'No internal publisher configured' };
  }
};

export const startSync = async (job: SyncJob): Promise<void> => {
  cancelled = false;
  tracker.init(job.platformIds);
  broadcastAllStatuses();

  // Validate configs upfront
  const validPlatforms: Array<{ id: string; config: PlatformConfig }> = [];
  for (const platformId of job.platformIds) {
    const config = allPlatformConfigs.find((c) => c.id === platformId);
    if (!config) {
      tracker.update(platformId, { state: 'failed', error: 'Unknown platform' });
      broadcastStatus(platformId);
      continue;
    }
    if (!config.contentTypes.includes(job.contentType)) {
      tracker.update(platformId, { state: 'skipped', reason: 'unsupported_content_type' });
      broadcastStatus(platformId);
      continue;
    }
    validPlatforms.push({ id: platformId, config });
  }

  // Phase 1: Open only the tabs that definitely need DOM execution.
  const tabMap = new Map<string, number>();
  const preopenPlatforms = validPlatforms.filter(({ config }) => shouldPreopenTab(config, job));
  const openResults = await Promise.allSettled(
    preopenPlatforms.map(async ({ id, config }) => {
      tracker.update(id, { state: 'checking' });
      broadcastStatus(id);
      const tabId = await openTabAndWait(config.publishUrl, false, config.tabReuseUrlPatterns);
      return { id, tabId };
    }),
  );

  for (const result of openResults) {
    if (result.status === 'fulfilled') {
      tabMap.set(result.value.id, result.value.tabId);
    } else {
      // Find which platform failed — mark it
      // (Promise.allSettled doesn't tell us the index easily, but the error is enough)
    }
  }

  // Mark platforms whose required tabs failed to open
  for (const { id } of preopenPlatforms) {
    if (!tabMap.has(id)) {
      tracker.update(id, { state: 'failed', error: 'Failed to open tab' });
      broadcastStatus(id);
    }
  }

  // Phase 2: Sequentially activate each tab and perform sync
  for (const { id, config } of validPlatforms) {
    if (cancelled) break;
    const tabId = tabMap.get(id);
    await syncOnePlatformWithTab(id, config, tabId, job);
  }

  await saveSyncRecord(job);
  chrome.runtime.sendMessage({ type: 'sync:complete' }).catch(() => {});
};

/** Sync one platform using an already-opened tab. Activates the tab first. */
const syncOnePlatformWithTab = async (
  platformId: string,
  config: PlatformConfig,
  preopenedTabId: number | undefined,
  job: SyncJob,
): Promise<void> => {
  if (cancelled) return;

  try {
    const mode = config.execution?.mode ?? 'dom';
    let tabId = preopenedTabId;

    if (shouldAttemptInternalApiFirst(config, job)) {
      if (config.execution?.internalApi && !tabId) {
        const reusableTab = await pickReusableTab(config.tabReuseUrlPatterns);
        if (reusableTab?.id) {
          tabId = reusableTab.id;
        } else {
          tracker.update(platformId, { state: 'checking' });
          broadcastStatus(platformId);
          tabId = await openTabAndWait(config.publishUrl, false, config.tabReuseUrlPatterns);
        }
      }

      const internalResult = await tryInternalPublish(platformId, config, job, tabId);
      if (internalResult.status === 'success') {
        if (tabId && internalResult.url) {
          try {
            await chrome.tabs.update(tabId, { url: internalResult.url });
          } catch {
            // Ignore navigation failures; sync status still reflects publish outcome.
          }
        }
        tracker.update(platformId, { state: 'success', url: internalResult.url });
        broadcastStatus(platformId);
        return;
      }
      if (mode === 'internal-api') {
        tracker.update(platformId, { state: 'failed', error: internalResult.error || 'Internal publish failed' });
        broadcastStatus(platformId);
        return;
      }
      if (!tabId) {
        tracker.update(platformId, { state: 'checking' });
        broadcastStatus(platformId);
        tabId = await openTabAndWait(config.publishUrl, false, config.tabReuseUrlPatterns);
      }
    } else if (!tabId) {
      if (config.execution?.preserveReusableTab) {
        const reusableTab = await pickReusableTab(config.tabReuseUrlPatterns);
        if (reusableTab?.id) {
          tabId = reusableTab.id;
        }
      }
      if (!tabId) {
        tracker.update(platformId, { state: 'checking' });
        broadcastStatus(platformId);
        tabId = await openTabAndWait(config.publishUrl, false, config.tabReuseUrlPatterns);
      }
    }

    tabId = await ensureAvailableTab(tabId, config);

    const runMainWorld = async <T>(
      func: (...args: any[]) => T | Promise<T>,
      args: any[] = [],
      retries = 2,
    ): Promise<Awaited<T> | undefined> => {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        tabId = await ensureAvailableTab(tabId, config);
        try {
          return await executeMainWorldWithRetry(tabId, func, args, retries);
        } catch (error) {
          if (!isTransientFrameError(error) || attempt === 1) {
            throw error;
          }
          tabId = await ensureAvailableTab(undefined, config);
          await activateTabAndFocusWindow(tabId);
          await maybeResolveUrl(config, tabId);
        }
      }

      return undefined;
    };

    const injectContentScript = async (): Promise<void> => {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        tabId = await ensureAvailableTab(tabId, config);
        try {
          await injectContentScriptWithRetry(tabId);
          return;
        } catch (error) {
          if (!isTransientFrameError(error) || attempt === 1) {
            throw error;
          }
          tabId = await ensureAvailableTab(undefined, config);
          await activateTabAndFocusWindow(tabId);
          await maybeResolveUrl(config, tabId);
        }
      }
    };

    // Activate tab and focus window so focus()/execCommand() work reliably.
    // Do NOT waitForTabLoadComplete here — SPAs (Weibo, Twitter) take too long
    // to reach status 'complete'. mainWorldFillField already polls for the element.
    await activateTabAndFocusWindow(tabId);
    await maybeResolveUrl(config, tabId);
    await normalizeMediumEditorUrl(platformId, tabId);

    if (cancelled) return;

    tracker.update(platformId, { state: 'publishing' });
    broadcastStatus(platformId);

    const platformContent = getPlatformTextContent(platformId, job.content, job.contentType);
    const textToFill = platformContent.slice(0, config.limits.textLength);
    const titleToFill =
      platformId === 'reddit'
        ? (((job.title ?? '').trim()) || textToFill.split('\n').find((line) => line.trim()) || '').slice(0, 300).trim()
        : job.title;
    const shouldPasteMarkdown = (
      platformId === 'note' ||
      platformId === 'douban' ||
      platformId === 'toutiao-article' ||
      platformId === 'weibo-article' ||
      platformId === 'sohu' ||
      platformId === 'wechat' ||
      platformId === 'wechat-post' ||
      platformId === 'zhihu' ||
      platformId === 'bilibili' ||
      platformId === 'xiaohongshu' ||
      isSubstackPlatform(platformId) ||
      platformId === 'brunch-story' ||
      platformId === 'naver-blog' ||
      isBaijiahaoArticlePlatform(platformId) ||
      platformId === 'csdn' ||
      platformId === 'wordpress' ||
      isZsxqArticlePlatform(platformId)
    ) && config.steps.includes('fillContent') && textToFill;
    const noteHtmlToFill = shouldPasteMarkdown
      ? String(marked.parse(textToFill))
      : '';
    const selectedTarget = job.targets?.[platformId];

    if (
      job.contentType === 'post' &&
      (platformId === 'wechat-post' || platformId === 'instagram') &&
      job.imageDataUrls.length === 0
    ) {
      tracker.update(platformId, { state: 'failed', error: '该平台的图文动态必须先上传至少一张图片' });
      broadcastStatus(platformId);
      return;
    }

    let currentTabUrl = (await chrome.tabs.get(tabId).catch(() => null))?.url ?? '';

    if (
      platformId === 'bilibili' &&
      !/^https:\/\/member\.bilibili\.com\/platform\/upload\/text\/new-edit(?:[/?#]|$)/i.test(currentTabUrl)
    ) {
      tabId = await navigateTabWithRecovery(
        tabId,
        'https://member.bilibili.com/platform/upload/text/new-edit',
        config,
        12_000,
      );
      await activateTabAndFocusWindow(tabId);
      currentTabUrl = (await chrome.tabs.get(tabId).catch(() => null))?.url ?? '';
    }

    if (
      isBaijiahaoArticlePlatform(platformId) && (
        !/^https:\/\/baijiahao\.baidu\.com\/builder\/rc\/edit(?:\?|$)/i.test(currentTabUrl) ||
        !/[?&]type=news(?:&|$)/i.test(currentTabUrl)
      )
    ) {
      tabId = await navigateTabWithRecovery(
        tabId,
        'https://baijiahao.baidu.com/builder/rc/edit?type=news',
        config,
        12_000,
      );
      await activateTabAndFocusWindow(tabId);
      currentTabUrl = (await chrome.tabs.get(tabId).catch(() => null))?.url ?? '';
    }

    const canReuseCurrentTargetPage =
      (platformId === 'reddit' && /^https:\/\/www\.reddit\.com\/r\/[^/]+\/submit/i.test(currentTabUrl)) ||
      (isZsxqPlatform(platformId) && (
        (isZsxqPostPlatform(platformId) && /^https:\/\/wx\.zsxq\.com\/dweb2\/index\/group\/[^/?#]+/i.test(currentTabUrl)) ||
        (isZsxqArticlePlatform(platformId) && /^https:\/\/wx\.zsxq\.com\/article\?groupId=/i.test(currentTabUrl))
      ));

    if ((platformId === 'reddit' || isZsxqPlatform(platformId)) && config.targetSelection?.required && !selectedTarget?.id && !canReuseCurrentTargetPage) {
      tracker.update(platformId, {
        state: 'failed',
        error: platformId === 'reddit' ? '请先选择 subreddit' : '请先选择知识星球目标',
      });
      broadcastStatus(platformId);
      return;
    }

    if (platformId === 'reddit' && selectedTarget?.id) {
      await chrome.tabs.update(tabId, { url: `https://www.reddit.com/r/${encodeURIComponent(selectedTarget.id)}/submit` });
      try {
        await waitForTabLoadComplete(tabId, 8_000);
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
      await activateTabAndFocusWindow(tabId);
    }

    if (isZsxqPlatform(platformId) && selectedTarget?.id) {
      const targetUrl = isZsxqArticlePlatform(platformId)
        ? `https://wx.zsxq.com/article?groupId=${encodeURIComponent(selectedTarget.id)}`
        : `https://wx.zsxq.com/group/${encodeURIComponent(selectedTarget.id)}`;
      await chrome.tabs.update(tabId, { url: targetUrl });
      try {
        await waitForTabLoadComplete(tabId, 8_000);
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
      await activateTabAndFocusWindow(tabId);
    }

    if (platformId === 'xiaohongshu' && job.contentType === 'post') {
      const ready = await runMainWorld<boolean>(
        mainWorldOpenXiaohongshuTextImagePost,
        [config.waitCondition?.timeoutMs ?? 8_000],
      );
      if (ready !== true) {
        tracker.update(platformId, { state: 'failed', error: '未打开小红书文字配图页' });
        broadcastStatus(platformId);
        return;
      }

      const limitedImages = [...job.imageDataUrls].slice(0, config.limits.imageCount ?? job.imageDataUrls.length);

      let uploadResult = await runMainWorld<boolean>(
        mainWorldInjectFilesToInput,
        [config.selectors.imageUpload ?? 'input[type="file"]', limitedImages, 'image', 'png', 3_500],
      );

      if (uploadResult !== true) {
        uploadResult = await runMainWorld<boolean>(
          mainWorldInjectFilesToInput,
          ['input[type="file"]', limitedImages, 'image', 'png', 5_000],
        );
      }

      if (uploadResult !== true) {
        tracker.update(platformId, { state: 'failed', error: '小红书图片上传入口未就绪' });
        broadcastStatus(platformId);
        return;
      }

      await new Promise((resolve) => setTimeout(resolve, 600));

      if (textToFill) {
        const fillResult = await runMainWorld<boolean>(
          mainWorldFillXiaohongshuComposer,
          [textToFill, config.waitCondition?.timeoutMs ?? 8_000],
        );

        if (fillResult !== true) {
          tracker.update(platformId, { state: 'failed', error: '未找到小红书正文输入框' });
          broadcastStatus(platformId);
          return;
        }
      }

      if (!job.autoPublish) {
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      const submitTriggered = await runMainWorld<boolean>(
        mainWorldClickWhenEnabled,
        [config.selectors.submitButton, 8_000, config.selectors.contentArea],
      );

      if (submitTriggered !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到小红书可发布按钮' });
        broadcastStatus(platformId);
        return;
      }

      const confirmed = await waitForPublishConfirmation(
        tabId,
        config,
        textToFill,
        config.successTimeoutMs ?? 15_000,
      );
      if (confirmed) {
        await closeTab(tabId);
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      tracker.update(platformId, { state: 'failed', error: '小红书已尝试发布，但未确认结果' });
      broadcastStatus(platformId);
      return;
    }

    if (platformId === 'xiaohongshu' && job.contentType === 'article') {
      const ready = await runMainWorld<boolean>(
        mainWorldOpenXiaohongshuArticleEditor,
        [config.waitCondition?.timeoutMs ?? 10_000],
      );
      if (ready !== true) {
        tracker.update(platformId, { state: 'failed', error: '未打开小红书长文编辑页' });
        broadcastStatus(platformId);
        return;
      }
    }

    if (platformId === 'wechat-post') {
      const fillResult = await runMainWorld<{ titleFilled: boolean; bodyFilled: boolean }>(
        mainWorldFillWechatPostEditor,
        [titleToFill ?? '', textToFill, noteHtmlToFill, config.waitCondition?.timeoutMs ?? 15_000],
      );

      if (!fillResult?.bodyFilled) {
        tracker.update(platformId, { state: 'failed', error: '未找到微信公众号贴图正文输入区' });
        broadcastStatus(platformId);
        return;
      }

      if ((titleToFill ?? '').trim() && !fillResult.titleFilled) {
        tracker.update(platformId, { state: 'failed', error: '未找到微信公众号贴图标题输入框' });
        broadcastStatus(platformId);
        return;
      }
    }

    if (platformId === 'reddit') {
      const fillResult = await runMainWorld<{ titleFilled: boolean; bodyFilled: boolean }>(
        mainWorldFillRedditPostEditor,
        [titleToFill ?? '', textToFill, config.waitCondition?.timeoutMs ?? 12_000],
      );

      if (!fillResult?.titleFilled) {
        tracker.update(platformId, { state: 'failed', error: '未找到 Reddit 标题输入框' });
        broadcastStatus(platformId);
        return;
      }

      if (!fillResult.bodyFilled) {
        tracker.update(platformId, { state: 'failed', error: '未找到 Reddit 正文输入区' });
        broadcastStatus(platformId);
        return;
      }
    }


    if (platformId === 'douban') {
      const filled = await runMainWorld<boolean>(
        mainWorldFillDoubanComposer,
        [textToFill, noteHtmlToFill, config.waitCondition?.timeoutMs ?? 10_000],
      );
      if (filled !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到豆瓣可写入的分享输入区' });
        broadcastStatus(platformId);
        return;
      }
      if (!job.autoPublish) {
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }
    }

    if (isZsxqPlatform(platformId)) {
      if (isZsxqArticlePlatform(platformId)) {
        const fillResult = await runMainWorld<{ titleFilled: boolean; bodyFilled: boolean }>(
          mainWorldFillZsxqArticle,
          [titleToFill ?? '', textToFill, noteHtmlToFill, config.waitCondition?.timeoutMs ?? 12_000],
        );
        if ((titleToFill ?? '').trim() && !fillResult?.titleFilled) {
          tracker.update(platformId, { state: 'failed', error: '未找到知识星球可写入的标题输入框' });
          broadcastStatus(platformId);
          return;
        }
        if (!fillResult?.bodyFilled) {
          tracker.update(platformId, { state: 'failed', error: '未找到知识星球可写入的正文输入区' });
          broadcastStatus(platformId);
          return;
        }
        if (!job.autoPublish) {
          tracker.update(platformId, { state: 'success' });
          broadcastStatus(platformId);
          return;
        }
      } else {
        const filled = await runMainWorld<boolean>(
          mainWorldFillZsxqComposer,
          [textToFill, config.waitCondition?.selector ?? config.selectors.contentArea, config.waitCondition?.timeoutMs ?? 10_000],
        );
        if (filled !== true) {
          tracker.update(platformId, { state: 'failed', error: '未找到知识星球可写入的主题输入区' });
          broadcastStatus(platformId);
          return;
        }
        if (!job.autoPublish && !jobHasMedia(job)) {
          tracker.update(platformId, { state: 'success' });
          broadcastStatus(platformId);
          return;
        }
      }
    }

    if (platformId === 'juejin-post') {
      const opened = await runMainWorld<boolean>(
        mainWorldActivateComposerByText,
        [['分享', '沸点', '圈子'], config.waitCondition?.selector ?? config.selectors.contentArea, config.waitCondition?.timeoutMs ?? 10_000],
      );
      if (opened !== true) {
        tracker.update(platformId, { state: 'failed', error: '未打开掘金沸点输入区' });
        broadcastStatus(platformId);
        return;
      }
    }

    if (isBaijiahaoPostPlatform(platformId)) {
      const filled = await runMainWorld<boolean>(
        mainWorldFillBaijiahaoDynamicComposer,
        [textToFill, config.waitCondition?.timeoutMs ?? 10_000],
      );
      if (filled !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到百家号动态可写入的作品描述输入区' });
        broadcastStatus(platformId);
        return;
      }
      if (!job.autoPublish && !jobHasMedia(job)) {
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }
    }

    if (isSubstackPlatform(platformId)) {
      if (isSubstackArticlePlatform(platformId)) {
        const currentTab = await chrome.tabs.get(tabId);
        if (!isSubstackAuthorHost(currentTab.url)) {
          const authorTabId = await pickSubstackAuthorTab();
          if (authorTabId) {
            tabId = authorTabId;
            await activateTabAndFocusWindow(tabId);
          } else {
            if (currentTab.url && !/^https:\/\/substack\.com\/?/i.test(currentTab.url)) {
              await chrome.tabs.update(tabId, { url: 'https://substack.com/' });
              try {
                await waitForTabLoadComplete(tabId, 10_000);
              } catch {
                await new Promise((resolve) => setTimeout(resolve, 800));
              }
            }

            const articleHref = await runMainWorld<string | false>(
              mainWorldGetSubstackArticleHref,
              [config.waitCondition?.timeoutMs ?? 15_000],
            );
            if (!articleHref) {
              tracker.update(platformId, { state: 'failed', error: '未找到 Substack Article 编辑器入口' });
              broadcastStatus(platformId);
              return;
            }

            await chrome.tabs.update(tabId, { url: articleHref });
            try {
              await waitForTabLoadComplete(tabId, 10_000);
            } catch {
              await new Promise((resolve) => setTimeout(resolve, 800));
            }
          }
        }

        const articleTab = await chrome.tabs.get(tabId);
        if (isSubstackAuthorHost(articleTab.url)) {
          const origin = new URL(articleTab.url!).origin;
          if (!articleTab.url?.includes('/publish/post')) {
            await chrome.tabs.update(tabId, { url: `${origin}/publish/post` });
            try {
              await waitForTabLoadComplete(tabId, 10_000);
            } catch {
              await new Promise((resolve) => setTimeout(resolve, 800));
            }
          }
          // If we are already on the author editor route, do not run the Create->Article
          // opener state machine again. It regressed the previously-working direct path.
        } else {
          const openComposer = await runMainWorld<boolean>(
            mainWorldOpenSubstackComposer,
            ['article', config.waitCondition?.timeoutMs ?? 15_000],
          );
          if (openComposer !== true) {
            tracker.update(platformId, { state: 'failed', error: '未打开 Substack Article 创作入口' });
            broadcastStatus(platformId);
            return;
          }
        }
      } else {
        const currentTab = await chrome.tabs.get(tabId);
        if (currentTab.url && !/^https:\/\/substack\.com\/?/i.test(currentTab.url)) {
          await chrome.tabs.update(tabId, { url: 'https://substack.com/' });
          try {
            await waitForTabLoadComplete(tabId, 10_000);
          } catch {
            await new Promise((resolve) => setTimeout(resolve, 800));
          }
        }
      }

      if (isSubstackNotePlatform(platformId)) {
        const openComposer = await runMainWorld<boolean>(
          mainWorldOpenSubstackComposer,
          ['note', config.waitCondition?.timeoutMs ?? 15_000],
        );
        if (openComposer !== true) {
          tracker.update(platformId, { state: 'failed', error: '未打开 Substack Note 创作入口' });
          broadcastStatus(platformId);
          return;
        }

        const fillResult = await runMainWorld<boolean>(
          mainWorldFillSubstackNoteComposer,
          [textToFill, noteHtmlToFill, config.waitCondition?.timeoutMs ?? 8_000],
        );
        if (fillResult !== true) {
          tracker.update(platformId, { state: 'failed', error: '未找到 Substack Note 输入框' });
          broadcastStatus(platformId);
          return;
        }

        if (jobHasMedia(job)) {
          await runMainWorld<boolean>(mainWorldClickSubstackNoteImageButton, [3_000]);
          const limitedImages = [...job.imageDataUrls].slice(0, config.limits.imageCount ?? job.imageDataUrls.length);
          const uploadResult = await runMainWorld<boolean>(
            mainWorldInjectFilesToInput,
            [config.selectors.imageUpload ?? 'input[type="file"]', limitedImages, 'image', 'png', 5_000, true],
          );
          if (uploadResult !== true) {
            tracker.update(platformId, { state: 'failed', error: 'Substack Note 图片上传入口未就绪' });
            broadcastStatus(platformId);
            return;
          }
        }

        if (!job.autoPublish) {
          tracker.update(platformId, { state: 'success' });
          broadcastStatus(platformId);
          return;
        }

        const submitTriggered = await runMainWorld<boolean>(
          mainWorldClickWhenEnabled,
          [config.selectors.submitButton, 8_000, config.selectors.contentArea],
        );
        if (submitTriggered !== true) {
          tracker.update(platformId, { state: 'failed', error: '未找到 Substack Note 可发布的发送按钮' });
          broadcastStatus(platformId);
          return;
        }

        const confirmed = await waitForPublishConfirmation(
          tabId,
          config,
          textToFill,
          config.successTimeoutMs ?? 12_000,
        );
        if (confirmed) {
          await closeTab(tabId);
          tracker.update(platformId, { state: 'success' });
          broadcastStatus(platformId);
          return;
        }

        tracker.update(platformId, { state: 'failed', error: 'Substack Note 已尝试发布，但未确认结果' });
        broadcastStatus(platformId);
        return;
      }
    }

    if (platformId === 'xiaoheihe') {
      const ready = await runMainWorld<boolean>(
        mainWorldPrepareXiaoheiheComposer,
        [config.waitCondition?.timeoutMs ?? 8_000],
      );
      if (ready !== true) {
        tracker.update(platformId, { state: 'failed', error: '未进入小黑盒图文编辑页' });
        broadcastStatus(platformId);
        return;
      }

      if (jobHasMedia(job)) {
        const limitedImages = [...job.imageDataUrls].slice(0, config.limits.imageCount ?? job.imageDataUrls.length);
        let uploadResult = await runMainWorld<boolean>(
          mainWorldInjectFilesToInput,
          [config.selectors.imageUpload ?? 'input[type="file"]', limitedImages, 'image', 'png', 4_000],
        );

        if (uploadResult !== true) {
          const imageButtonReady = await runMainWorld<boolean>(
            mainWorldClickNearestImageButton,
            [config.selectors.contentArea, 3_000],
          );
          if (imageButtonReady === true) {
            uploadResult = await runMainWorld<boolean>(
              mainWorldInjectFilesToInput,
              ['input[type="file"]', limitedImages, 'image', 'png', 5_000, true],
            );
          }
        }

        if (uploadResult !== true) {
          tracker.update(platformId, { state: 'failed', error: '小黑盒图片上传入口未就绪' });
          broadcastStatus(platformId);
          return;
        }
      }

      const computedTitle = (job.title?.trim() || textToFill.split('\n').find((line) => line.trim()) || textToFill).slice(0, 30).trim();
      if (computedTitle) {
        await runMainWorld<boolean>(
          mainWorldFillTitleField,
          [config.selectors.titleInput ?? 'input', computedTitle, 5_000],
        );
      }

      const fillResult = await runMainWorld<boolean>(
        mainWorldFillField,
        [config.selectors.contentArea, textToFill, config.waitCondition?.timeoutMs ?? 8_000],
      );
      if (fillResult !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到小黑盒正文输入框' });
        broadcastStatus(platformId);
        return;
      }

      if (!job.autoPublish) {
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      const submitTriggered = await runMainWorld<boolean>(
        mainWorldClickWhenEnabled,
        [config.selectors.submitButton, 8_000, config.selectors.contentArea],
      );
      if (submitTriggered !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到小黑盒可发布按钮' });
        broadcastStatus(platformId);
        return;
      }

      const confirmed = await waitForPublishConfirmation(
        tabId,
        config,
        textToFill,
        config.successTimeoutMs ?? 12_000,
      );
      if (confirmed) {
        await closeTab(tabId);
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      tracker.update(platformId, { state: 'failed', error: '小黑盒已尝试发布，但未确认结果' });
      broadcastStatus(platformId);
      return;
    }

    if (platformId === 'twitter' && job.autoPublish && !jobHasMedia(job)) {
      await runMainWorld(mainWorldInstallTwitterSubmitProbe);

      const fastSubmitResult = await runMainWorld<boolean>(
        mainWorldComposeAndSubmitTwitter,
        [
          config.selectors.contentArea,
          config.selectors.submitButton,
          textToFill,
          config.waitCondition?.timeoutMs ?? 4_000,
        ],
      );

      if (fastSubmitResult === true) {
        const probeResult = await waitForSubmitProbe(tabId, 'twitterCreatePost', 8_000);
        if (probeResult?.status === 'success') {
          await closeTab(tabId);
          tracker.update(platformId, { state: 'success' });
          broadcastStatus(platformId);
          return;
        }
      }
    }

    if (platformId === 'weibo' && job.autoPublish && !jobHasMedia(job)) {
      await runMainWorld(mainWorldInstallWeiboSubmitProbe);

      const fastSubmitResult = await runMainWorld<boolean>(
        mainWorldComposeAndSubmitWeibo,
        [
          config.selectors.contentArea,
          config.selectors.submitButton,
          textToFill,
          config.waitCondition?.timeoutMs ?? 4_000,
        ],
      );

      if (fastSubmitResult === true) {
        const probeResult = await waitForSubmitProbe(tabId, 'weiboCreatePost', 8_000);
        if (probeResult?.status === 'success') {
          await closeTab(tabId);
          tracker.update(platformId, { state: 'success' });
          broadcastStatus(platformId);
          return;
        }
      }
    }

    if ((platformId === 'threads' || platformId === 'facebook' || platformId === 'linkedin' || platformId === 'okjike') && job.autoPublish && !jobHasMedia(job)) {
      if (platformId === 'threads') {
        const intentUrl = `https://www.threads.com/intent/post?text=${encodeURIComponent(
          textToFill,
        )}`;
        await chrome.tabs.update(tabId, { url: intentUrl });
        try {
          await waitForTabLoadComplete(tabId, 8_000);
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 800));
        }
        const fastSubmitResult = await runMainWorld<boolean>(
          mainWorldSubmitThreadsIntentPost,
          [
            textToFill,
            config.waitCondition?.timeoutMs ?? 4_000,
          ],
        );

        if (fastSubmitResult === true) {
          const confirmed = await waitForPublishConfirmation(
            tabId,
            config,
            textToFill,
            config.successTimeoutMs ?? 12_000,
          );
          if (confirmed) {
            await closeTab(tabId);
            tracker.update(platformId, { state: 'success' });
            broadcastStatus(platformId);
            return;
          }
          tracker.update(platformId, {
            state: 'failed',
            error: 'Threads 已执行发布，但未确认结果；已停止二次提交以避免重复发帖',
          });
          broadcastStatus(platformId);
          return;
        }
      } else if (platformId === 'facebook') {
        const fastSubmitResult = await runMainWorld<boolean>(
          mainWorldComposeAndSubmitFacebookPost,
          [
            textToFill,
            config.waitCondition?.timeoutMs ?? 5_000,
          ],
        );
        if (fastSubmitResult === true) {
          const confirmed = await waitForPublishConfirmation(
            tabId,
            config,
            textToFill,
            config.successTimeoutMs ?? 12_000,
          );
          if (confirmed) {
            await closeTab(tabId);
            tracker.update(platformId, { state: 'success' });
            broadcastStatus(platformId);
            return;
          }
        }
      } else if (platformId === 'okjike') {
        const fastSubmitResult = await runMainWorld<boolean>(
          mainWorldComposeAndSubmitJikePost,
          [
            textToFill,
            config.waitCondition?.timeoutMs ?? 4_000,
          ],
        );
        if (fastSubmitResult === true) {
          const confirmed = await waitForPublishConfirmation(
            tabId,
            config,
            textToFill,
            config.successTimeoutMs ?? 12_000,
          );
          if (confirmed) {
            await closeTab(tabId);
            tracker.update(platformId, { state: 'success' });
            broadcastStatus(platformId);
            return;
          }
          tracker.update(platformId, {
            state: 'failed',
            error: '即刻已尝试自动发布，但未确认结果；已停止通用回退以避免异常二次操作',
          });
          broadcastStatus(platformId);
          return;
        }
        tracker.update(platformId, {
          state: 'failed',
          error: '未找到即刻可发布的输入区或发送按钮',
        });
        broadcastStatus(platformId);
        return;
      } else if (platformId === 'linkedin') {
        const openResult = await runMainWorld<boolean>(
          mainWorldOpenLinkedInComposer,
          [config.waitCondition?.timeoutMs ?? 8_000],
        );
        if (openResult !== true) {
          tracker.update(platformId, {
            state: 'failed',
            error: '未打开 LinkedIn 发帖入口',
          });
          broadcastStatus(platformId);
          return;
        }

        const fastSubmitResult = await runMainWorld<boolean>(
          mainWorldComposeAndSubmitContentEditablePost,
          [
            config.selectors.contentArea,
            config.selectors.submitButton,
            textToFill,
            config.waitCondition?.timeoutMs ?? 4_000,
          ],
        );

        if (fastSubmitResult === true) {
          const confirmed = await waitForPublishConfirmation(
            tabId,
            config,
            textToFill,
            config.successTimeoutMs ?? 12_000,
          );
          if (confirmed) {
            await closeTab(tabId);
            tracker.update(platformId, { state: 'success' });
            broadcastStatus(platformId);
            return;
          }
        }
      } else if (config.selectors.preClickTrigger) {
        await runMainWorld(
          mainWorldClickWhenEnabled,
          [config.selectors.preClickTrigger, config.waitCondition?.timeoutMs ?? 8_000],
        );
        await new Promise((r) => setTimeout(r, 150));
      }

      if (platformId !== 'threads' && platformId !== 'facebook' && platformId !== 'okjike') {
        const fastSubmitResult = await runMainWorld<boolean>(
          mainWorldComposeAndSubmitContentEditablePost,
          [
            config.selectors.contentArea,
            config.selectors.submitButton,
            textToFill,
            config.waitCondition?.timeoutMs ?? 4_000,
          ],
        );

        if (fastSubmitResult === true) {
          const confirmed = await waitForPublishConfirmation(
            tabId,
            config,
            textToFill,
            config.successTimeoutMs ?? 12_000,
          );
          if (confirmed) {
            await closeTab(tabId);
            tracker.update(platformId, { state: 'success' });
            broadcastStatus(platformId);
            return;
          }
        }
      }
    }

    if ((platformId === 'threads' || platformId === 'facebook' || platformId === 'linkedin' || platformId === 'okjike') && !job.autoPublish && !jobHasMedia(job)) {
      if (platformId === 'threads') {
        const intentUrl = `https://www.threads.com/intent/post?text=${encodeURIComponent(
          textToFill,
        )}`;
        await chrome.tabs.update(tabId, { url: intentUrl });
        try {
          await waitForTabLoadComplete(tabId, 8_000);
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 800));
        }
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      if (platformId === 'facebook') {
        const fillResult = await runMainWorld<boolean>(
          mainWorldOpenAndFillFacebookComposer,
          [
            textToFill,
            config.waitCondition?.timeoutMs ?? 5_000,
          ],
        );

        if (fillResult !== true) {
          tracker.update(platformId, {
            state: 'failed',
            error: '未打开发帖弹层或未找到 Facebook 输入框',
          });
          broadcastStatus(platformId);
          return;
        }

        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      if (platformId === 'okjike') {
        const fillResult = await runMainWorld<boolean>(
          mainWorldOpenAndFillJikeComposer,
          [
            textToFill,
            config.waitCondition?.timeoutMs ?? 4_000,
          ],
        );

        if (fillResult !== true) {
          tracker.update(platformId, {
            state: 'failed',
            error: '未找到即刻输入框',
          });
          broadcastStatus(platformId);
          return;
        }

        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      if (platformId === 'linkedin') {
        const openResult = await runMainWorld<boolean>(
          mainWorldOpenLinkedInComposer,
          [config.waitCondition?.timeoutMs ?? 8_000],
        );
        if (openResult !== true) {
          tracker.update(platformId, {
            state: 'failed',
            error: '未打开 LinkedIn 发帖入口',
          });
          broadcastStatus(platformId);
          return;
        }

        const fillResult = await runMainWorld<boolean>(
          mainWorldOpenAndFillContentEditablePost,
          [
            config.selectors.contentArea,
            textToFill,
            config.waitCondition?.timeoutMs ?? 4_000,
          ],
        );

        if (fillResult !== true) {
          tracker.update(platformId, {
            state: 'failed',
            error: '未找到 LinkedIn 可写入的输入框',
          });
          broadcastStatus(platformId);
          return;
        }

        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      let opened = true;

      if (config.selectors.preClickTrigger) {
        const openResult = await runMainWorld<boolean>(
          mainWorldClickWhenEnabled,
          [config.selectors.preClickTrigger, config.waitCondition?.timeoutMs ?? 8_000],
        );
        opened = openResult === true;
        await new Promise((r) => setTimeout(r, 150));
      }

      const fillResult = await runMainWorld<boolean>(
        mainWorldOpenAndFillContentEditablePost,
        [
          config.selectors.contentArea,
          job.content.slice(0, config.limits.textLength),
          config.waitCondition?.timeoutMs ?? 4_000,
        ],
      );

      if (!opened || fillResult !== true) {
        tracker.update(platformId, {
          state: 'failed',
          error: opened ? '未找到可写入的输入框' : '未打开发帖入口',
        });
        broadcastStatus(platformId);
        return;
      }

      tracker.update(platformId, { state: 'success' });
      broadcastStatus(platformId);
      return;
    }

    if (platformId === 'instagram' && jobHasMedia(job)) {
      const openResult = await runMainWorld<boolean>(
        mainWorldOpenInstagramCreateDialog,
        [config.waitCondition?.timeoutMs ?? 8_000],
      );
      if (openResult !== true) {
        tracker.update(platformId, { state: 'failed', error: '未打开 Instagram 创建入口' });
        broadcastStatus(platformId);
        return;
      }

      const limitedImages = [...job.imageDataUrls].slice(0, config.limits.imageCount ?? job.imageDataUrls.length);
      const selectResult = await runMainWorld<boolean>(
        mainWorldClickInstagramSelectFromComputer,
        [4_000],
      );
      if (selectResult !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到 Instagram 选择图片按钮' });
        broadcastStatus(platformId);
        return;
      }

      const uploadResult = await runMainWorld<boolean>(
        mainWorldInjectFilesToInput,
        [config.selectors.imageUpload ?? 'input[type="file"]', limitedImages, 'image', 'png', 5_000, true],
      );
      if (uploadResult !== true) {
        tracker.update(platformId, { state: 'failed', error: 'Instagram 图片上传入口未就绪' });
        broadcastStatus(platformId);
        return;
      }

      const advanced = await runMainWorld<boolean>(
        mainWorldAdvanceInstagramPostComposer,
        [8_000, config.selectors.contentArea],
      );
      if (advanced !== true) {
        tracker.update(platformId, { state: 'failed', error: 'Instagram 未进入说明文字编辑页' });
        broadcastStatus(platformId);
        return;
      }

      if (textToFill) {
        const fillResult = await runMainWorld<boolean>(
          mainWorldFillField,
          [config.selectors.contentArea, textToFill, 5_000],
        );
        if (fillResult !== true) {
          tracker.update(platformId, { state: 'failed', error: '未找到 Instagram 说明文字输入框' });
          broadcastStatus(platformId);
          return;
        }
      }

      if (!job.autoPublish) {
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      const submitTriggered = await runMainWorld<boolean>(
        mainWorldClickWhenEnabled,
        [config.selectors.submitButton, 8_000, config.selectors.contentArea],
      );
      if (submitTriggered !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到 Instagram 可发布的发送按钮' });
        broadcastStatus(platformId);
        return;
      }

      const confirmed = await waitForPublishConfirmation(
        tabId,
        config,
        textToFill,
        config.successTimeoutMs ?? 15_000,
      );
      if (confirmed) {
        await closeTab(tabId);
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      tracker.update(platformId, { state: 'failed', error: 'Instagram 已尝试带图发布，但未确认结果' });
      broadcastStatus(platformId);
      return;
    }

    if (platformId === 'instagram' && !job.autoPublish) {
      const openResult = await runMainWorld<boolean>(
        mainWorldOpenInstagramCreateDialog,
        [config.waitCondition?.timeoutMs ?? 8_000],
      );
      if (openResult !== true) {
        tracker.update(platformId, { state: 'failed', error: '未打开 Instagram 创建入口' });
        broadcastStatus(platformId);
        return;
      }
      await new Promise((r) => setTimeout(r, 250));
      tracker.update(platformId, { state: 'success' });
      broadcastStatus(platformId);
      return;
    }

    if (platformId === 'bluesky') {
      const composerReady = await runMainWorld<boolean>(
        mainWorldOpenBlueskyComposerDialog,
        [config.waitCondition?.timeoutMs ?? 6_000],
      );

      if (composerReady !== true) {
        tracker.update(platformId, { state: 'failed', error: '未打开 Bluesky 发帖弹窗' });
        broadcastStatus(platformId);
        return;
      }

      const fillResult = await runMainWorld<boolean>(
        mainWorldFillField,
        ['div[role="dialog"] div[contenteditable="true"], div[role="dialog"] [role="textbox"], textarea[data-testid="composerTextArea"]', textToFill, 6_000],
      );

      if (fillResult !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到 Bluesky 可写入的输入框' });
        broadcastStatus(platformId);
        return;
      }

      if (jobHasMedia(job)) {
        const limitedImages = [...job.imageDataUrls].slice(0, config.limits.imageCount ?? job.imageDataUrls.length);
        let uploadResult = await runMainWorld<boolean>(
          mainWorldInjectFilesToInput,
          ['div[role="dialog"] input[type="file"], input[type="file"][accept*="image"], input[type="file"]', limitedImages, 'image', 'png', 2_500, true],
        );

        if (uploadResult !== true) {
          const imageButtonReady = await runMainWorld<boolean>(
            mainWorldClickBlueskyComposerImageButton,
            [3_000],
          );

          if (imageButtonReady !== true) {
            tracker.update(platformId, { state: 'failed', error: '未找到 Bluesky 图片按钮' });
            broadcastStatus(platformId);
            return;
          }

          uploadResult = await runMainWorld<boolean>(
            mainWorldInjectFilesToInput,
            [config.selectors.imageUpload ?? 'input[type="file"]', limitedImages, 'image', 'png', 5_000, true],
          );
        }

        if (uploadResult !== true) {
          uploadResult = await runMainWorld<boolean>(
            mainWorldDropFilesOnBlueskyComposer,
            [limitedImages, 3_500],
          );
        }

        if (uploadResult !== true) {
          tracker.update(platformId, { state: 'failed', error: 'Bluesky 图片上传入口未就绪' });
          broadcastStatus(platformId);
          return;
        }
      }

      if (!job.autoPublish) {
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      const submitTriggered = await runMainWorld<boolean>(
        mainWorldClickWhenEnabled,
        [config.selectors.submitButton, 8_000, config.selectors.contentArea],
      );

      if (submitTriggered !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到 Bluesky 可发布的发送按钮' });
        broadcastStatus(platformId);
        return;
      }

      const confirmed = await waitForPublishConfirmation(
        tabId,
        config,
        textToFill,
        config.successTimeoutMs ?? 12_000,
      );
      if (confirmed) {
        await closeTab(tabId);
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      tracker.update(platformId, { state: 'failed', error: 'Bluesky 已尝试发布，但未确认结果' });
      broadcastStatus(platformId);
      return;
    }

    if (platformId === 'okjike' && jobHasMedia(job)) {
      const fillResult = await runMainWorld<boolean>(
        mainWorldOpenAndFillJikeComposer,
        [textToFill, config.waitCondition?.timeoutMs ?? 4_000],
      );

      if (fillResult !== true) {
        tracker.update(platformId, { state: 'failed', error: '未打开始终可用的即刻输入框' });
        broadcastStatus(platformId);
        return;
      }

      const imagesToUpload = job.contentType === 'article' && job.coverImageDataUrl
        ? [job.coverImageDataUrl, ...job.imageDataUrls.filter((url) => url !== job.coverImageDataUrl)]
        : [...job.imageDataUrls];
      const limitedImages = imagesToUpload.slice(0, config.limits.imageCount ?? imagesToUpload.length);
      const uploadResult = await runMainWorld<boolean>(
        mainWorldInjectFilesToInput,
        [config.selectors.imageUpload ?? 'input[type="file"]', limitedImages, 'image', 'png', 5_000, true],
      );

      if (uploadResult !== true) {
        tracker.update(platformId, { state: 'failed', error: '即刻图片上传入口未就绪' });
        broadcastStatus(platformId);
        return;
      }

      if (!job.autoPublish) {
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      const submitTriggered = await runMainWorld<boolean>(
        mainWorldClickWhenEnabled,
        [config.selectors.submitButton, 8_000, config.selectors.contentArea],
      );

      if (submitTriggered !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到即刻可发布的发送按钮' });
        broadcastStatus(platformId);
        return;
      }

      const confirmed = await waitForPublishConfirmation(
        tabId,
        config,
        textToFill,
        config.successTimeoutMs ?? 12_000,
      );
      if (confirmed) {
        await closeTab(tabId);
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }
      tracker.update(platformId, {
        state: 'failed',
        error: '即刻已尝试自动发布，但未确认结果；已停止通用回退以避免异常二次操作',
      });
      broadcastStatus(platformId);
      return;
    }

    if (platformId === 'weibo' && jobHasMedia(job)) {
      const fillResult = await runMainWorld<boolean>(
        mainWorldFillField,
        [config.selectors.contentArea, textToFill, config.waitCondition?.timeoutMs ?? 4_000],
      );

      if (fillResult !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到微博可写入的输入框' });
        broadcastStatus(platformId);
        return;
      }

      const limitedImages = [...job.imageDataUrls].slice(0, config.limits.imageCount ?? job.imageDataUrls.length);
      const uploadResult = await runMainWorld<boolean>(
        mainWorldInjectFilesToInput,
        [config.selectors.imageUpload ?? 'input[type="file"]', limitedImages, 'image', 'png', 5_000],
      );

      if (uploadResult !== true) {
        tracker.update(platformId, { state: 'failed', error: '微博图片上传入口未就绪' });
        broadcastStatus(platformId);
        return;
      }

      if (!job.autoPublish) {
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      await runMainWorld(mainWorldInstallWeiboSubmitProbe);
      const submitTriggered = await runMainWorld<boolean>(
        mainWorldClickWhenEnabled,
        [config.selectors.submitButton, 8_000, config.selectors.contentArea],
      );

      if (submitTriggered !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到微博可发布的发送按钮' });
        broadcastStatus(platformId);
        return;
      }

      const probeResult = await waitForSubmitProbe(tabId, 'weiboCreatePost', 8_000);
      if (probeResult?.status === 'success') {
        await closeTab(tabId);
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      const confirmed = await waitForPublishConfirmation(
        tabId,
        config,
        textToFill,
        config.successTimeoutMs ?? 12_000,
      );
      if (confirmed) {
        await closeTab(tabId);
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      tracker.update(platformId, { state: 'failed', error: '微博已尝试带图发布，但未确认结果' });
      broadcastStatus(platformId);
      return;
    }

    if (platformId === 'twitter' && jobHasMedia(job)) {
      const fillResult = await runMainWorld<boolean>(
        mainWorldFillField,
        [config.selectors.contentArea, textToFill, config.waitCondition?.timeoutMs ?? 4_000],
      );

      if (fillResult !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到 X 可写入的输入框' });
        broadcastStatus(platformId);
        return;
      }

      const limitedImages = [...job.imageDataUrls].slice(0, config.limits.imageCount ?? job.imageDataUrls.length);
      const uploadResult = await runMainWorld<boolean>(
        mainWorldInjectFilesToInput,
        [config.selectors.imageUpload ?? 'input[type="file"]', limitedImages, 'image', 'png', 5_000],
      );

      if (uploadResult !== true) {
        tracker.update(platformId, { state: 'failed', error: 'X 图片上传入口未就绪' });
        broadcastStatus(platformId);
        return;
      }

      if (!job.autoPublish) {
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      await runMainWorld(mainWorldInstallTwitterSubmitProbe);
      const submitTriggered = await runMainWorld<boolean>(
        mainWorldClickWhenEnabled,
        [config.selectors.submitButton, 8_000, config.selectors.contentArea],
      );

      if (submitTriggered !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到 X 可发布的发送按钮' });
        broadcastStatus(platformId);
        return;
      }

      const probeResult = await waitForSubmitProbe(tabId, 'twitterCreatePost', 8_000);
      if (probeResult?.status === 'success') {
        await closeTab(tabId);
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      const confirmed = await waitForPublishConfirmation(
        tabId,
        config,
        textToFill,
        config.successTimeoutMs ?? 8_000,
      );
      if (confirmed) {
        await closeTab(tabId);
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      tracker.update(platformId, { state: 'failed', error: 'X 已尝试带图发布，但未确认结果' });
      broadcastStatus(platformId);
      return;
    }

    if (platformId === 'threads' && jobHasMedia(job)) {
      const intentUrl = `https://www.threads.com/intent/post?text=${encodeURIComponent(
        textToFill,
      )}`;
      await chrome.tabs.update(tabId, { url: intentUrl });
      try {
        await waitForTabLoadComplete(tabId, 8_000);
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 800));
      }

      const fillResult = await runMainWorld<boolean>(
        mainWorldEnsureThreadsIntentText,
        [textToFill, config.waitCondition?.timeoutMs ?? 4_000],
      );
      if (fillResult !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到 Threads intent 发帖输入框' });
        broadcastStatus(platformId);
        return;
      }

      const imageButtonReady = await runMainWorld<boolean>(
        mainWorldClickThreadsImageButton,
        [3_000],
      );
      if (imageButtonReady !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到 Threads 图片按钮' });
        broadcastStatus(platformId);
        return;
      }

      const limitedImages = [...job.imageDataUrls].slice(0, config.limits.imageCount ?? job.imageDataUrls.length);
      const uploadResult = await runMainWorld<boolean>(
        mainWorldInjectFilesToInput,
        ['input[type="file"][accept*="image/avif"][accept*="video/mp4"]', limitedImages, 'image', 'png', 5_000, true],
      );
      if (uploadResult !== true) {
        tracker.update(platformId, { state: 'failed', error: 'Threads 图片上传入口未就绪' });
        broadcastStatus(platformId);
        return;
      }

      if (!job.autoPublish) {
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      const submitTriggered = await runMainWorld<boolean>(
        mainWorldClickWhenEnabled,
        [config.selectors.submitButton, 8_000, config.selectors.contentArea],
      );
      if (submitTriggered !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到 Threads 可发布的发送按钮' });
        broadcastStatus(platformId);
        return;
      }

      const confirmed = await waitForPublishConfirmation(
        tabId,
        config,
        textToFill,
        config.successTimeoutMs ?? 12_000,
      );
      if (confirmed) {
        await closeTab(tabId);
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      tracker.update(platformId, { state: 'failed', error: 'Threads 已尝试带图发布，但未确认结果' });
      broadcastStatus(platformId);
      return;
    }

    if (platformId === 'facebook' && jobHasMedia(job)) {
      const fillResult = await runMainWorld<boolean>(
        mainWorldOpenAndFillFacebookComposer,
        [
          textToFill,
          config.waitCondition?.timeoutMs ?? 5_000,
        ],
      );

      if (fillResult !== true) {
        tracker.update(platformId, {
          state: 'failed',
          error: '未打开发帖弹层或未找到 Facebook 输入框',
        });
        broadcastStatus(platformId);
        return;
      }

      const limitedImages = [...job.imageDataUrls].slice(0, config.limits.imageCount ?? job.imageDataUrls.length);
      const imageButtonReady = await runMainWorld<boolean>(
        mainWorldClickFacebookImageButton,
        [3_000],
      );

      if (imageButtonReady !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到 Facebook 图片按钮' });
        broadcastStatus(platformId);
        return;
      }

      const uploadResult = await runMainWorld<boolean>(
        mainWorldInjectFilesToInput,
        [config.selectors.imageUpload ?? 'input[type="file"]', limitedImages, 'image', 'png', 5_000, true],
      );
      if (uploadResult !== true) {
        tracker.update(platformId, { state: 'failed', error: 'Facebook 图片上传入口未就绪' });
        broadcastStatus(platformId);
        return;
      }

      if (!job.autoPublish) {
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      const submitTriggered = await runMainWorld<boolean>(
        mainWorldClickWhenEnabled,
        [config.selectors.submitButton, 8_000, config.selectors.contentArea],
      );
      if (submitTriggered !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到 Facebook 可发布的发送按钮' });
        broadcastStatus(platformId);
        return;
      }

      const confirmed = await waitForPublishConfirmation(
        tabId,
        config,
        textToFill,
        config.successTimeoutMs ?? 12_000,
      );
      if (confirmed) {
        await closeTab(tabId);
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      tracker.update(platformId, { state: 'failed', error: 'Facebook 已尝试带图发布，但未确认结果' });
      broadcastStatus(platformId);
      return;
    }

    if (platformId === 'linkedin' && jobHasMedia(job)) {
      const openResult = await runMainWorld<boolean>(
        mainWorldOpenLinkedInComposer,
        [config.waitCondition?.timeoutMs ?? 8_000],
      );
      if (openResult !== true) {
        tracker.update(platformId, { state: 'failed', error: '未打开 LinkedIn 发帖入口' });
        broadcastStatus(platformId);
        return;
      }
      await new Promise((r) => setTimeout(r, 150));

      const fillResult = await runMainWorld<boolean>(
        mainWorldOpenAndFillContentEditablePost,
        [config.selectors.contentArea, textToFill, config.waitCondition?.timeoutMs ?? 4_000],
      );
      if (fillResult !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到 LinkedIn 可写入的输入框' });
        broadcastStatus(platformId);
        return;
      }

      const limitedImages = [...job.imageDataUrls].slice(0, config.limits.imageCount ?? job.imageDataUrls.length);
      const pastedImages = await runMainWorld<boolean>(
        mainWorldPasteImagesIntoComposer,
        [config.selectors.contentArea, limitedImages, 4_000],
      );
      if (pastedImages !== true) {
        await runMainWorld<boolean>(
          mainWorldClickLinkedInImageButton,
          [3_000],
        );

        const uploadResult = await runMainWorld<boolean>(
          mainWorldInjectFilesToInput,
          [config.selectors.imageUpload ?? 'input[type="file"]', limitedImages, 'image', 'png', 5_000],
        );
        if (uploadResult !== true) {
          tracker.update(platformId, { state: 'failed', error: 'LinkedIn 图片上传入口未就绪' });
          broadcastStatus(platformId);
          return;
        }
      }

      if (!job.autoPublish) {
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      const submitTriggered = await runMainWorld<boolean>(
        mainWorldClickWhenEnabled,
        [config.selectors.submitButton, 8_000, config.selectors.contentArea],
      );
      if (submitTriggered !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到 LinkedIn 可发布的发送按钮' });
        broadcastStatus(platformId);
        return;
      }

      const confirmed = await waitForPublishConfirmation(
        tabId,
        config,
        textToFill,
        config.successTimeoutMs ?? 12_000,
      );
      if (confirmed) {
        await closeTab(tabId);
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      tracker.update(platformId, { state: 'failed', error: 'LinkedIn 已尝试带图发布，但未确认结果' });
      broadcastStatus(platformId);
      return;
    }

    if (platformId === 'toutiao' && jobHasMedia(job)) {
      const fillResult = await runMainWorld<boolean>(
        mainWorldFillField,
        [config.selectors.contentArea, textToFill, config.waitCondition?.timeoutMs ?? 4_000],
      );
      if (fillResult !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到微头条可写入的输入框' });
        broadcastStatus(platformId);
        return;
      }

      const limitedImages = [...job.imageDataUrls].slice(0, config.limits.imageCount ?? job.imageDataUrls.length);
      const pastedImages = await runMainWorld<boolean>(
        mainWorldPasteImagesIntoComposer,
        [config.selectors.contentArea, limitedImages, 4_000],
      );
      if (pastedImages !== true) {
        const uploadResult = await runMainWorld<boolean>(
          mainWorldInjectFilesToInput,
          [config.selectors.imageUpload ?? 'input[type="file"]', limitedImages, 'image', 'png', 5_000],
        );
        if (uploadResult !== true) {
          tracker.update(platformId, { state: 'failed', error: '微头条图片上传入口未就绪' });
          broadcastStatus(platformId);
          return;
        }
      }

      if (!job.autoPublish) {
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      const submitTriggered = await runMainWorld<boolean>(
        mainWorldClickWhenEnabled,
        [config.selectors.submitButton, 8_000, config.selectors.contentArea],
      );
      if (submitTriggered !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到微头条可发布的发送按钮' });
        broadcastStatus(platformId);
        return;
      }

      const confirmed = await waitForPublishConfirmation(
        tabId,
        config,
        textToFill,
        config.successTimeoutMs ?? 12_000,
      );
      if (confirmed) {
        await closeTab(tabId);
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      tracker.update(platformId, { state: 'failed', error: '微头条已尝试带图发布，但未确认结果' });
      broadcastStatus(platformId);
      return;
    }

    if (
      isBaijiahaoPostPlatform(platformId) ||
      platformId === 'bilibili-post'
    ) {
      if (isBaijiahaoPostPlatform(platformId)) {
        tabId = await navigateTabWithRecovery(
          tabId,
          'https://baijiahao.baidu.com/builder/rc/edit?type=events',
          config,
        );
      }

      const shouldUploadBeforeText = false;

      if (shouldUploadBeforeText) {
        const limitedImages = [...job.imageDataUrls].slice(0, config.limits.imageCount ?? job.imageDataUrls.length);

        let uploadResult = await runMainWorld<boolean>(
          mainWorldInjectFilesToInput,
          [config.selectors.imageUpload ?? 'input[type="file"]', limitedImages, 'image', 'png', 2_500, true],
        );

        if (uploadResult !== true) {
          const imageButtonReady = await runMainWorld<boolean>(
            mainWorldClickNearestImageButton,
            ['#richEditor', 3_500],
          );

          if (imageButtonReady === true) {
            uploadResult = await runMainWorld<boolean>(
              mainWorldInjectFilesToInput,
              [config.selectors.imageUpload ?? 'input[type="file"]', limitedImages, 'image', 'png', 5_000, true],
            );
          }
        }

        if (uploadResult !== true) {
          tracker.update(platformId, { state: 'failed', error: '未找到可上传的动态图片入口' });
          broadcastStatus(platformId);
          return;
        }
      }

      if (textToFill) {
        if (platformId === 'bilibili-post' && titleToFill?.trim()) {
          const titleFillResult = await runMainWorld<boolean>(
            mainWorldFillTitleField,
            [config.selectors.titleInput ?? '', titleToFill.trim(), config.waitCondition?.timeoutMs ?? 8_000],
          );
          if (titleFillResult !== true) {
            tracker.update(platformId, { state: 'failed', error: '未找到可写入的动态标题输入框' });
            broadcastStatus(platformId);
            return;
          }
        }

        let fillResult: boolean | undefined;
        if (platformId === 'bilibili-post') {
          fillResult = await runMainWorld<boolean>(
            mainWorldFillBilibiliDynamicComposer,
            [textToFill, config.waitCondition?.timeoutMs ?? 10_000],
          );
        } else {
          fillResult = await runMainWorld<boolean>(
            mainWorldFillField,
            [config.selectors.contentArea, textToFill, config.waitCondition?.timeoutMs ?? 8_000],
          );
        }
        if (fillResult !== true) {
          tracker.update(platformId, { state: 'failed', error: '未找到可写入的动态输入框' });
          broadcastStatus(platformId);
          return;
        }
      }

      if (jobHasMedia(job) && !shouldUploadBeforeText) {
        const limitedImages = [...job.imageDataUrls].slice(0, config.limits.imageCount ?? job.imageDataUrls.length);

        let uploadResult: boolean | undefined;

        if (platformId === 'bilibili-post') {
          uploadResult = await runMainWorld<boolean>(
            mainWorldUploadBilibiliDynamicImages,
            [limitedImages, 9_000],
          );
        } else if (isBaijiahaoPostPlatform(platformId)) {
          uploadResult = await runMainWorld<boolean>(
            mainWorldUploadBaijiahaoDynamicImages,
            [limitedImages, 8_000],
          );
        } else {
          uploadResult = await runMainWorld<boolean>(
            mainWorldInjectFilesToInput,
            [config.selectors.imageUpload ?? 'input[type="file"]', limitedImages, 'image', 'png', 2_500, true],
          );

          if (uploadResult !== true) {
            const imageButtonReady = await runMainWorld<boolean>(
              mainWorldClickNearestImageButton,
              [config.selectors.contentArea, 3_500],
            );

            if (imageButtonReady === true) {
              uploadResult = await runMainWorld<boolean>(
                mainWorldInjectFilesToInput,
                [config.selectors.imageUpload ?? 'input[type="file"]', limitedImages, 'image', 'png', 5_000, true],
              );
            }
          }
        }

        if (uploadResult !== true && isBaijiahaoPostPlatform(platformId)) {
          uploadResult = await runMainWorld<boolean>(
            mainWorldPasteImagesIntoComposer,
            [config.selectors.contentArea, limitedImages, 2_500],
          );
        }

        if (uploadResult !== true) {
          tracker.update(platformId, { state: 'failed', error: '动态图片上传入口未就绪' });
          broadcastStatus(platformId);
          return;
        }
      }

      if (!job.autoPublish) {
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      const submitTriggered = await runMainWorld<boolean>(
        mainWorldClickWhenEnabled,
        [config.selectors.submitButton, 8_000, config.selectors.contentArea],
      );
      if (submitTriggered !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到动态可发布的发送按钮' });
        broadcastStatus(platformId);
        return;
      }

      const confirmed = await waitForPublishConfirmation(
        tabId,
        config,
        textToFill,
        config.successTimeoutMs ?? 12_000,
      );
      if (confirmed) {
        await closeTab(tabId);
        tracker.update(platformId, { state: 'success' });
        broadcastStatus(platformId);
        return;
      }

      tracker.update(platformId, { state: 'failed', error: '动态已尝试带图发布，但未确认结果' });
      broadcastStatus(platformId);
      return;
    }

    // --- Pre-click trigger (e.g. LinkedIn "Start a post" button) ---
    if (config.selectors.preClickTrigger) {
      await runMainWorld(
        mainWorldClickWhenEnabled,
        [config.selectors.preClickTrigger, config.waitCondition?.timeoutMs ?? 10_000],
      );
      await new Promise((r) => setTimeout(r, 150));
    }
    const hasFillContent = config.steps.includes('fillContent');
    const hasFillTitle = config.steps.includes('fillTitle');

    const stepsForMainWorld: PublishStep[] = ['fillContent', 'fillTitle'];
    if (job.autoPublish) stepsForMainWorld.push('submit');

    const remainingSteps = config.steps.filter(
      (s) => !stepsForMainWorld.includes(s)
    ).filter((step) => {
      if (step === 'submit' && !job.autoPublish) return false;
      if (step === 'uploadImages') {
        return job.imageDataUrls.length > 0
          || (job.contentType === 'article' && !!job.coverImageDataUrl && !config.selectors.coverImageUpload)
          || (platformId === 'wechat-post' && !!job.coverImageDataUrl);
      }
      if (step === 'uploadCoverImage') return job.contentType === 'article' && !!job.coverImageDataUrl;
      if (step === 'uploadAudio') return !!job.audioDataUrl;
      return true;
    });

    // --- MAIN-world text fill first; only inject content.js if remaining steps really need it ---
    if (
      job.contentType === 'article' &&
      textToFill &&
      (platformId === 'bilibili' ||
        isBaijiahaoArticlePlatform(platformId) ||
        platformId === 'brunch-story' ||
        platformId === 'csdn' ||
        platformId === 'wechat' ||
        platformId === 'sspai' ||
        platformId === 'medium' ||
        platformId === 'xiaohongshu' ||
        platformId === 'naver-blog' ||
        platformId === 'wordpress')
    ) {
      if (platformId === 'bilibili' || isBaijiahaoArticlePlatform(platformId) || platformId === 'wordpress') {
        const fillResult = await runMainWorld<MainWorldArticleFillResult>(
          platformId === 'bilibili'
            ? mainWorldFillBilibiliArticle
            : isBaijiahaoArticlePlatform(platformId)
              ? mainWorldFillBaijiahaoArticle
              : mainWorldFillWordpressArticle,
          [job.title, textToFill, noteHtmlToFill, config.waitCondition?.timeoutMs ?? 15_000],
        );

        if ((titleToFill ?? '').trim() && !fillResult?.titleFilled) {
          tracker.update(platformId, {
            state: 'failed',
            error:
              platformId === 'bilibili'
                ? '未找到 B站专栏 可写入的标题输入框'
                : isBaijiahaoArticlePlatform(platformId)
                  ? '未找到百家号可写入的标题输入框'
                  : '未找到 WordPress 可写入的标题输入框',
          });
          broadcastStatus(platformId);
          return;
        }

        if (!fillResult?.bodyFilled) {
          tracker.update(platformId, {
            state: 'failed',
            error:
              platformId === 'bilibili'
                ? '未找到 B站专栏 可写入的正文输入区'
                : isBaijiahaoArticlePlatform(platformId)
                  ? '未找到百家号可写入的正文输入区'
                  : '未找到 WordPress 可写入的正文输入区',
          });
          broadcastStatus(platformId);
          return;
        }
      } else {
        const customFilled = await runMainWorld<boolean>(
          platformId === 'csdn'
            ? mainWorldFillCsdnArticle
            : platformId === 'wechat'
              ? mainWorldFillWechatArticle
              : platformId === 'medium'
                ? mainWorldFillMediumArticle
                : platformId === 'naver-blog'
                  ? mainWorldFillNaverBlogArticle
                : mainWorldFillModernArticle,
          platformId === 'wechat' || platformId === 'sspai' || platformId === 'medium' || platformId === 'brunch-story' || platformId === 'xiaohongshu'
            ? [
                config.selectors.titleInput,
                config.selectors.contentArea,
                job.title,
                textToFill,
                noteHtmlToFill,
                config.waitCondition?.timeoutMs ?? 15_000,
                platformId === 'brunch-story' || platformId === 'xiaohongshu',
              ]
            : platformId === 'naver-blog'
              ? [job.title, textToFill, noteHtmlToFill, config.waitCondition?.timeoutMs ?? 15_000]
            : [job.title, textToFill, noteHtmlToFill, config.waitCondition?.timeoutMs ?? 15_000],
        );
        if (customFilled !== true) {
          tracker.update(platformId, { state: 'failed', error: '未找到可写入的标题或正文输入区' });
          broadcastStatus(platformId);
          return;
        }
      }
    } else if (!isBaijiahaoPostPlatform(platformId)) {

      if (hasFillTitle && titleToFill && config.selectors.titleInput) {
        const titleFilled = await runMainWorld<boolean>(
          mainWorldFillTitleField,
          [config.selectors.titleInput, titleToFill, config.waitCondition?.timeoutMs ?? 8_000],
        );
        if (titleFilled !== true) {
          tracker.update(platformId, { state: 'failed', error: '未找到可写入的标题输入框' });
          broadcastStatus(platformId);
          return;
        }
      }

      if (hasFillContent && textToFill) {
        const contentFilled = await runMainWorld<boolean>(
          shouldPasteMarkdown
            ? mainWorldPasteMarkdownField
            : (job.contentType === 'article' ? mainWorldFillArticleContentField : mainWorldFillField),
          shouldPasteMarkdown
            ? [config.selectors.contentArea, textToFill, noteHtmlToFill, config.waitCondition?.timeoutMs ?? 10_000]
            : [config.selectors.contentArea, textToFill, config.waitCondition?.timeoutMs ?? 10_000],
        );
        if (contentFilled !== true) {
          tracker.update(platformId, { state: 'failed', error: '未找到可写入的正文输入区' });
          broadcastStatus(platformId);
          return;
        }
      }
    }

    if (remainingSteps.length > 0) {
      await injectContentScript();
    }

    if (remainingSteps.length > 0) {
      tabId = await ensureAvailableTab(tabId, config);
      const executeMsg: BackgroundToContentMessage = {
        type: 'execute',
        config: { ...config, steps: remainingSteps as PublishStep[] },
        job: {
          contentType: job.contentType,
          title: titleToFill,
          content: platformContent,
          coverImageDataUrl: job.coverImageDataUrl,
          imageDataUrls: job.imageDataUrls,
          audioDataUrl: job.audioDataUrl,
          autoPublish: job.autoPublish,
        },
      };

      const result = await sendMessageToTab<ContentToBackgroundMessage>(tabId, executeMsg);

      if (result.type === 'execute:failed') {
        tracker.update(platformId, { state: 'failed', error: result.error });
        broadcastStatus(platformId);
        return;
      }
    }

    // --- Auto-submit via MAIN world ---
    if (job.autoPublish && config.steps.includes('submit')) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      const successTimeoutMs = config.successTimeoutMs ?? (job.contentType === 'post' ? 10_000 : 30_000);

      // Install submit probes before clicking
      if (config.successProbe === 'twitterCreatePost') {
        await runMainWorld(mainWorldInstallTwitterSubmitProbe);
      }

      if (config.successProbe === 'weiboCreatePost') {
        await runMainWorld(mainWorldInstallWeiboSubmitProbe);
      }

      // Unified submit: always use mainWorldClickWhenEnabled
      const submitTriggered = await runMainWorld<boolean>(
        mainWorldClickWhenEnabled,
        [config.selectors.submitButton, 8000, config.selectors.contentArea],
      );

      if (submitTriggered !== true) {
        tracker.update(platformId, { state: 'failed', error: 'Submit button not found or disabled' });
        broadcastStatus(platformId);
        return;
      }

      // Wait for probe-based confirmation if available
      if (config.successProbe) {
        const probeResult = await waitForSubmitProbe(tabId, config.successProbe, Math.min(successTimeoutMs, 8_000));

        if (probeResult?.status === 'success') {
          await closeTab(tabId);
          tracker.update(platformId, { state: 'success' });
          broadcastStatus(platformId);
          return;
        }

        if (probeResult?.status === 'error') {
          tracker.update(platformId, { state: 'failed', error: probeResult.error ?? `${config.name} publish request failed` });
          broadcastStatus(platformId);
          return;
        }
      }

      // --- Fallback: DOM-based publish confirmation ---
      const confirmed = await waitForPublishConfirmation(tabId, config, textToFill, successTimeoutMs);

      if (!confirmed) {
        tracker.update(platformId, { state: 'failed', error: 'Publish could not be confirmed' });
        broadcastStatus(platformId);
        return;
      }

      await closeTab(tabId);
    }

    tracker.update(platformId, { state: 'success' });
  } catch (err) {
    const errorMsg = String(err);
    console.error(`[Meloo] Sync failed for ${platformId}:`, errorMsg);
    tracker.update(platformId, { state: 'failed', error: errorMsg });
  }

  broadcastStatus(platformId);
};

export const cancelSync = (): void => {
  cancelled = true;
};

// ---------------------------------------------------------------------------
// MAIN-world functions (serialised, must be self-contained)
// ---------------------------------------------------------------------------

/**
 * Fill a text field in the page's MAIN world.
 * Works with input/textarea AND contenteditable (Draft.js, Lexical, etc.).
 */
function mainWorldFillField(selector: string, text: string, waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      if (el instanceof HTMLBodyElement) {
        const ownerWin = el.ownerDocument.defaultView;
        const frameEl = ownerWin?.frameElement;
        if (frameEl instanceof HTMLElement) {
          const frameStyle = ownerWin?.parent?.getComputedStyle(frameEl) ?? window.getComputedStyle(frameEl);
          const frameRect = frameEl.getBoundingClientRect();
          return frameStyle.display !== 'none' && frameStyle.visibility !== 'hidden' && frameStyle.opacity !== '0' && frameRect.width > 0 && frameRect.height > 0;
        }
        return el.ownerDocument.documentElement.clientWidth > 0 && el.ownerDocument.documentElement.clientHeight > 0;
      }
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const normalizeWritable = (candidate: Element | null): HTMLElement | null => {
      if (!(candidate instanceof HTMLElement)) return null;
      const fromClosest = (candidate.closest('input, textarea, [contenteditable="true"], [role="textbox"]') as HTMLElement | null);
      if (fromClosest) return fromClosest;
      const shadowRoot = candidate.shadowRoot ?? null;
      if (shadowRoot) {
        const shadowWritable = shadowRoot.querySelector('input, textarea, [contenteditable="true"], [role="textbox"]');
        if (shadowWritable instanceof HTMLElement) return shadowWritable;
      }
      if ('value' in candidate && typeof (candidate as HTMLInputElement & { value?: unknown }).value === 'string') return candidate;
      return candidate;
    };

    const isWritable = (candidate: HTMLElement): boolean => {
      if (candidate instanceof HTMLInputElement || candidate instanceof HTMLTextAreaElement) {
        return !candidate.disabled && !candidate.readOnly;
      }
      if ('value' in candidate && typeof (candidate as HTMLInputElement & { value?: unknown }).value === 'string') {
        const writableCandidate = candidate as HTMLElement & { disabled?: boolean; readOnly?: boolean };
        return !writableCandidate.disabled && !writableCandidate.readOnly;
      }
      return candidate.getAttribute('contenteditable') === 'true' || candidate.getAttribute('role') === 'textbox';
    };

    const findInDocument = (doc: Document): HTMLElement | null => {
      const candidates = Array.from(doc.querySelectorAll(selector));
      const visible = candidates.find((candidate): candidate is HTMLElement => {
        const normalized = normalizeWritable(candidate);
        return !!normalized && isVisible(normalized) && isWritable(normalized);
      });
      return visible ? normalizeWritable(visible) : null;
    };

    const findTarget = (): HTMLElement | null => {
      let visible = findInDocument(document);
      if (visible) return visible;
      for (const frame of Array.from(document.querySelectorAll('iframe'))) {
        try {
          const doc = frame.contentDocument;
          if (!doc) continue;
          visible = findInDocument(doc);
          if (visible) return visible;
        } catch {
          // Ignore cross-origin iframes.
        }
      }
      return null;
    };

    const poll = () => {
      const el = findTarget();
      if (el) { fill(el); return; }
      if (Date.now() - start > waitMs) {
        console.warn(`[Meloo:MAIN] Timeout waiting for "${selector}"`);
        resolve(false);
        return;
      }
      setTimeout(poll, 100);
    };

    const fill = (el: HTMLElement) => {
      const ownerDoc = el.ownerDocument;
      const ownerWin = ownerDoc.defaultView ?? window;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        const proto = el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, text);
        else (el as HTMLInputElement).value = text;
        // Reset React's _valueTracker so it sees the new value as a change
        const tracker = (el as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
        if (tracker) tracker.setValue('');
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        resolve(true);
        return;
      }

      if ('value' in el && typeof (el as HTMLInputElement & { value?: unknown }).value === 'string') {
        try {
          (el as HTMLInputElement & { value: string }).value = text;
        } catch {
          // Fall through to text-based fill below if the custom element rejects direct assignment.
        }
        el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        resolve(true);
        return;
      }

      // contenteditable
      el.focus();
      setTimeout(() => {
        const sel = ownerWin.getSelection();
        if (sel) {
          const range = ownerDoc.createRange();
          range.selectNodeContents(el);
          sel.removeAllRanges();
          sel.addRange(range);
        }
        if (ownerDoc.execCommand('insertText', false, text)) { resolve(true); return; }

        try {
          const dt = new DataTransfer();
          dt.setData('text/plain', text);
          el.dispatchEvent(new ClipboardEvent('paste', {
            bubbles: true, cancelable: true, clipboardData: dt,
          }));
        } catch { /* fall through */ }

        if (!el.textContent || !el.textContent.includes(text.slice(0, 10))) {
          el.textContent = text;
          el.dispatchEvent(new InputEvent('beforeinput', {
            bubbles: true, cancelable: true, inputType: 'insertText', data: text,
          }));
          el.dispatchEvent(new InputEvent('input', {
            bubbles: true, inputType: 'insertText', data: text,
          }));
        }
        resolve(true);
      }, 50);
    };

    poll();
  });
}

function mainWorldFillFieldAfterDraftRestore(
  selector: string,
  text: string,
  waitMs: number,
  settleMs = 800,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    const normalizedTarget = text.replace(/\s+/g, ' ').trim();
    let lastSnapshot = '';
    let stableSince = 0;
    let targetSeenAt = 0;
    let filledAt = 0;

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const normalizeWritable = (candidate: Element | null): HTMLElement | null => {
      if (!(candidate instanceof HTMLElement)) return null;
      const el =
        candidate.closest('input, textarea, [contenteditable="true"], [role="textbox"]') as HTMLElement | null
        ?? candidate;
      if (!isVisible(el)) return null;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        return !el.disabled && !el.readOnly ? el : null;
      }
      return el.getAttribute('contenteditable') === 'true' || el.getAttribute('role') === 'textbox' ? el : null;
    };

    const readValue = (el: HTMLElement): string =>
      el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : (el.textContent ?? '');

    const clearAndFill = (el: HTMLElement): void => {
      const ownerDoc = el.ownerDocument;
      const ownerWin = ownerDoc.defaultView ?? window;

      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        const proto = el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, '');
        else el.value = '';
        const tracker = (el as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
        if (tracker) tracker.setValue('');
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward', data: '' }));
        if (setter) setter.call(el, text);
        else el.value = text;
        if (tracker) tracker.setValue('');
        el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        el.focus();
        const sel = ownerWin.getSelection();
        if (sel) {
          const range = ownerDoc.createRange();
          range.selectNodeContents(el);
          sel.removeAllRanges();
          sel.addRange(range);
        }
        ownerDoc.execCommand('delete', false);
        if (!ownerDoc.execCommand('insertText', false, text)) {
          el.textContent = text;
        }
        el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      }
      filledAt = Date.now();
    };

    const findTarget = (): HTMLElement | null => {
      const direct = Array.from(document.querySelectorAll(selector))
        .map((candidate) => normalizeWritable(candidate))
        .find((candidate): candidate is HTMLElement => !!candidate);
      if (direct) return direct;
      const active = normalizeWritable(document.activeElement);
      if (active) return active;
      return null;
    };

    const poll = () => {
      const target = findTarget();
      if (!target) {
        if (Date.now() - start > waitMs) {
          resolve(false);
          return;
        }
        setTimeout(poll, 120);
        return;
      }

      if (!targetSeenAt) targetSeenAt = Date.now();
      const snapshot = readValue(target).trim();
      if (snapshot !== lastSnapshot) {
        lastSnapshot = snapshot;
        stableSince = Date.now();
      }

      const stableEnough = stableSince > 0 && Date.now() - stableSince >= settleMs;
      const waitedLongEnough = Date.now() - targetSeenAt >= Math.min(1500, waitMs / 2);

      if (!stableEnough && !waitedLongEnough) {
        if (Date.now() - start > waitMs) {
          resolve(false);
          return;
        }
        setTimeout(poll, 120);
        return;
      }

      const currentBeforeFill = readValue(target).replace(/\s+/g, ' ').trim();
      if (currentBeforeFill !== normalizedTarget) {
        clearAndFill(target);
      }

      setTimeout(() => {
        const current = readValue(target).replace(/\s+/g, ' ').trim();
        const matches = current === normalizedTarget || current.includes(normalizedTarget);

        // The page may restore an older draft after our first write. Keep
        // enforcing the current test content until it remains stable.
        if (matches) {
          if (filledAt && Date.now() - filledAt >= 1_200) {
            resolve(true);
            return;
          }
          lastSnapshot = current;
          stableSince = Date.now();
          setTimeout(poll, 200);
          return;
        }

        if (Date.now() - start > waitMs) {
          resolve(false);
          return;
        }

        stableSince = 0;
        lastSnapshot = current;
        clearAndFill(target);
        setTimeout(poll, 250);
      }, 700);
    };

    poll();
  });
}

function mainWorldFillDedaoFieldAfterDraftRestore(
  selector: string,
  text: string,
  waitMs: number,
  settleMs = 800,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    const normalizedTarget = text.replace(/\s+/g, ' ').trim();
    let lastSnapshot = '';
    let stableSince = 0;
    let targetSeenAt = 0;
    let lastFillAt = 0;

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const normalizeEditor = (candidate: Element | null): HTMLElement | null => {
      if (!(candidate instanceof HTMLElement)) return null;
      const el =
        candidate.closest('#richEditor, [contenteditable="true"], [role="textbox"], textarea, input[type="text"]') as HTMLElement | null
        ?? candidate;
      if (!isVisible(el)) return null;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        return !el.disabled && !el.readOnly ? el : null;
      }
      return el.getAttribute('contenteditable') === 'true' || el.getAttribute('role') === 'textbox' ? el : null;
    };

    const readValue = (el: HTMLElement): string =>
      el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : (el.textContent ?? '');

    const dispatchKeyboard = (el: HTMLElement, type: 'keydown' | 'keyup', key: string): void => {
      el.dispatchEvent(new KeyboardEvent(type, {
        bubbles: true,
        cancelable: true,
        key,
        code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
      }));
    };

    const dispatchComposition = (
      el: HTMLElement,
      type: 'compositionstart' | 'compositionupdate' | 'compositionend',
      data: string,
    ): void => {
      try {
        el.dispatchEvent(new CompositionEvent(type, { bubbles: true, cancelable: true, data }));
      } catch {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'data', { value: data });
        el.dispatchEvent(event);
      }
    };

    const dispatchInput = (el: HTMLElement, textValue: string): void => {
      try {
        el.dispatchEvent(new InputEvent('beforeinput', {
          bubbles: true,
          cancelable: true,
          data: textValue,
          inputType: 'insertCompositionText',
        }));
      } catch {
        el.dispatchEvent(new Event('beforeinput', { bubbles: true, cancelable: true }));
      }
      try {
        el.dispatchEvent(new InputEvent('input', {
          bubbles: true,
          data: textValue,
          inputType: 'insertCompositionText',
        }));
      } catch {
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    };

    const clearAndFill = (el: HTMLElement): void => {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        const proto = el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, text);
        else el.value = text;
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        lastFillAt = Date.now();
        return;
      }

      el.focus();
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(el);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      document.execCommand('delete', false);
      el.textContent = '';
      dispatchComposition(el, 'compositionstart', '');
      for (const char of text) {
        dispatchKeyboard(el, 'keydown', char);
        dispatchComposition(el, 'compositionupdate', char);
        dispatchInput(el, char);
        dispatchKeyboard(el, 'keyup', char);
      }
      el.textContent = text;
      dispatchComposition(el, 'compositionend', text);
      dispatchInput(el, text);
      lastFillAt = Date.now();
    };

    const findTarget = (): HTMLElement | null => {
      const direct = Array.from(document.querySelectorAll(selector))
        .map((candidate) => normalizeEditor(candidate))
        .find((candidate): candidate is HTMLElement => !!candidate);
      if (direct) return direct;
      const active = normalizeEditor(document.activeElement);
      if (active) return active;
      return null;
    };

    const poll = () => {
      const target = findTarget();
      if (!target) {
        if (Date.now() - start > waitMs) {
          resolve(false);
          return;
        }
        setTimeout(poll, 150);
        return;
      }

      if (!targetSeenAt) targetSeenAt = Date.now();
      const snapshot = readValue(target).replace(/\s+/g, ' ').trim();
      if (snapshot !== lastSnapshot) {
        lastSnapshot = snapshot;
        stableSince = Date.now();
      }

      const stableEnough = stableSince > 0 && Date.now() - stableSince >= settleMs;
      const waitedLongEnough = Date.now() - targetSeenAt >= Math.min(1800, waitMs / 2);

      if (!stableEnough && !waitedLongEnough) {
        if (Date.now() - start > waitMs) {
          resolve(false);
          return;
        }
        setTimeout(poll, 150);
        return;
      }

      const current = readValue(target).replace(/\s+/g, ' ').trim();
      if (current !== normalizedTarget) {
        clearAndFill(target);
      }

      setTimeout(() => {
        const latest = readValue(target).replace(/\s+/g, ' ').trim();
        if ((latest === normalizedTarget || latest.includes(normalizedTarget)) && lastFillAt && Date.now() - lastFillAt >= 1200) {
          resolve(true);
          return;
        }

        if (Date.now() - start > waitMs) {
          resolve(false);
          return;
        }

        lastSnapshot = latest;
        stableSince = 0;
        setTimeout(poll, 250);
      }, 800);
    };

    poll();
  });
}

function mainWorldFillBilibiliDynamicComposer(text: string, waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    const selector = 'div.bili-dyn-publishing__input div.bili-rich-textarea__inner[contenteditable="true"]';

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const click = (el: HTMLElement) => {
      const rect = el.getBoundingClientRect();
      const x = rect.left + Math.min(20, rect.width / 2);
      const y = rect.top + Math.min(20, rect.height / 2);
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      el.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      el.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      el.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      el.click();
      el.focus();
    };

    const fill = (editor: HTMLElement) => {
      click(editor);
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(editor);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      document.execCommand('delete', false);
      editor.innerHTML = '';
      const paragraph = document.createElement('p');
      paragraph.textContent = text;
      editor.appendChild(paragraph);

      try {
        editor.dispatchEvent(new InputEvent('beforeinput', {
          bubbles: true,
          cancelable: true,
          data: text,
          inputType: 'insertText',
        }));
      } catch {
        editor.dispatchEvent(new Event('beforeinput', { bubbles: true, cancelable: true }));
      }

      try {
        editor.dispatchEvent(new InputEvent('input', {
          bubbles: true,
          data: text,
          inputType: 'insertText',
        }));
      } catch {
        editor.dispatchEvent(new Event('input', { bubbles: true }));
      }

      setTimeout(() => {
        const latest = (editor.textContent ?? '').replace(/\s+/g, ' ').trim();
        resolve(latest.includes(text.replace(/\s+/g, ' ').trim()));
      }, 300);
    };

    const poll = () => {
      const editor = Array.from(document.querySelectorAll(selector))
        .find((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate));
      if (editor) {
        fill(editor);
        return;
      }
      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 100);
    };

    poll();
  });
}

function mainWorldUploadBilibiliDynamicImages(
  dataUrls: readonly string[],
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    const rootSelector = 'div.bili-dyn-publishing';
    const editorSelector = 'div.bili-rich-textarea__inner[contenteditable="true"]';
    const buttonSelector = 'div.bili-dyn-publishing__tools__item.pic';
    const uploaderSelector = 'div.bili-dyn-publishing__image-upload';
    const uploaderContentSelector = 'div.bili-pics-uploader__content';
    const addSelector = 'div.bili-pics-uploader__add';
    const previewSelector = 'div.bili-dyn-publishing__image-upload img, div.bili-pics-uploader__content img, div.bili-dyn-publishing__image-upload [style*="background-image"], div.bili-pics-uploader__content [style*="background-image"]';
    let latestInputSnapshot: HTMLInputElement[] = [];
    let observedInput: HTMLInputElement | null = null;
    let imageModeClickedAt = 0;
    let addClickedAt = 0;
    let filesInjected = false;
    let dropTriggeredAt = 0;
    let observerStarted = false;

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const dataUrlToFile = (dataUrl: string, filename: string): File => {
      const [header, data] = dataUrl.split(',');
      const mime = header.match(/:(.*?);/)?.[1] ?? 'application/octet-stream';
      const binary = atob(data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return new File([bytes], filename, { type: mime });
    };

    const click = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      el.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      el.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      el.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      el.click();
    };

    const findPublishingRoot = (): HTMLElement | null =>
      Array.from(document.querySelectorAll(rootSelector))
        .find((candidate): candidate is HTMLElement => {
          if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
          const editor = candidate.querySelector(editorSelector);
          return editor instanceof HTMLElement && isVisible(editor);
        }) ?? null;

    const queryInRoot = (selector: string): HTMLElement | null => {
      const root = findPublishingRoot();
      if (!root) return null;
      const candidate = root.querySelector(selector);
      return candidate instanceof HTMLElement ? candidate : null;
    };

    const hasPreview = (): boolean =>
      Array.from((findPublishingRoot() ?? document).querySelectorAll(previewSelector))
        .some((candidate) => candidate instanceof HTMLElement && isVisible(candidate));

    const uploaderReady = (): boolean => {
      const uploader = queryInRoot(uploaderSelector);
      return uploader instanceof HTMLElement && isVisible(uploader);
    };

    const imageModeReady = (): boolean => {
      const button = document.querySelector(buttonSelector);
      return (
        uploaderReady() ||
        (button instanceof HTMLElement && button.classList.contains('active'))
      );
    };

    const getCandidateInputs = (): HTMLInputElement[] =>
      [
        ...Array.from((findPublishingRoot() ?? document).querySelectorAll('input[type="file"]')),
        ...Array.from(document.querySelectorAll('input[type="file"]')),
      ]
        .filter((candidate): candidate is HTMLInputElement => candidate instanceof HTMLInputElement && !candidate.disabled)
        .filter((candidate) => {
          const accept = candidate.accept.toLowerCase();
          return accept === '' || accept.includes('image');
        })
        .filter((candidate, index, list) => list.indexOf(candidate) === index);

    const startInputObserver = () => {
      if (observerStarted) return;
      const root = document.body ?? document.documentElement;
      if (!root) return;
      observerStarted = true;
      const observer = new MutationObserver(() => {
        const inputs = getCandidateInputs();
        observedInput = inputs[inputs.length - 1] ?? observedInput;
      });
      observer.observe(root, { childList: true, subtree: true });
    };

    const injectToLatestInput = (): boolean => {
      const inputs = getCandidateInputs();
      const spawned = inputs.filter((candidate) => !latestInputSnapshot.includes(candidate));
      const input = observedInput ?? spawned[spawned.length - 1] ?? inputs[inputs.length - 1] ?? null;
      if (!input) return false;
      const dt = new DataTransfer();
      dataUrls.forEach((url, index) => dt.items.add(dataUrlToFile(url, `bilibili-post-${index}.png`)));
      input.files = dt.files;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      observedInput = null;
      return true;
    };

    const clickAddTile = (): boolean => {
      const add = queryInRoot(addSelector);
      const content = queryInRoot(uploaderContentSelector);
      const target =
        (content instanceof HTMLElement && isVisible(content) ? content : null)
        ?? (add instanceof HTMLElement ? (add.closest(uploaderContentSelector) as HTMLElement | null) : null)
        ?? (add instanceof HTMLElement && isVisible(add) ? add : null);
      if (!(target instanceof HTMLElement) || !isVisible(target)) return false;
      latestInputSnapshot = getCandidateInputs();
      startInputObserver();
      click(target);
      addClickedAt = Date.now();
      return true;
    };

    const clickImageMode = (): boolean => {
      const button = queryInRoot(buttonSelector);
      if (!(button instanceof HTMLElement) || !isVisible(button)) return false;
      click(button);
      imageModeClickedAt = Date.now();
      return true;
    };

    const dispatchDropToUploader = (): boolean => {
      const target = queryInRoot(uploaderContentSelector) ?? queryInRoot(uploaderSelector) ?? queryInRoot(addSelector);
      if (!(target instanceof HTMLElement) || !isVisible(target)) return false;

      try {
        const dt = new DataTransfer();
        dataUrls.forEach((url, index) => dt.items.add(dataUrlToFile(url, `bilibili-post-${index}.png`)));

        const createEvent = (type: string): Event => {
          try {
            return new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt });
          } catch {
            const event = new Event(type, { bubbles: true, cancelable: true });
            Object.defineProperty(event, 'dataTransfer', { value: dt });
            return event;
          }
        };

        target.dispatchEvent(createEvent('dragenter'));
        target.dispatchEvent(createEvent('dragover'));
        target.dispatchEvent(createEvent('drop'));
        dropTriggeredAt = Date.now();
        return true;
      } catch {
        return false;
      }
    };

    const poll = () => {
      startInputObserver();

      if (hasPreview()) {
        resolve(true);
        return;
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }

      if (injectToLatestInput()) {
        filesInjected = true;
        setTimeout(poll, 250);
        return;
      }

      if (!imageModeReady()) {
        if (Date.now() - imageModeClickedAt > 500) {
          clickImageMode();
        }
        setTimeout(poll, 200);
        return;
      }

      if (!filesInjected && Date.now() - addClickedAt > 700) {
        clickAddTile();
      }

      if (!filesInjected && Date.now() - addClickedAt > 1200 && Date.now() - dropTriggeredAt > 1200) {
        dispatchDropToUploader();
      }

      setTimeout(poll, 200);
    };

    poll();
  });
}

function mainWorldFillZhihuThoughtComposer(text: string, waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    const TOP_REGION_MAX_Y = 260;
    const LEFT_REGION_MAX_X = Math.min(window.innerWidth * 0.76, 980);
    let lastOpenActionAt = 0;
    const selector = [
      '.WritePinV2-Form .public-DraftEditor-content[contenteditable="true"]',
      '.WritePinV2-Form .DraftEditor-editorContainer div[contenteditable="true"]',
      '[data-contents="true"][contenteditable="true"]',
      'div[role="textbox"][contenteditable="true"]',
      'div[contenteditable="true"][data-placeholder*="分享此刻的想法"]',
      'div[contenteditable="true"][aria-placeholder*="分享此刻的想法"]',
      'div[contenteditable="true"][aria-label*="分享此刻的想法"]',
    ].join(', ');

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const isInTopComposerRegion = (el: HTMLElement): boolean => {
      const rect = el.getBoundingClientRect();
      return rect.top >= 0 && rect.top <= TOP_REGION_MAX_Y && rect.left >= 0 && rect.left <= LEFT_REGION_MAX_X;
    };

    const normalizeText = (value: string | null | undefined): string =>
      (value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

    const isTitleLike = (el: HTMLElement): boolean => {
      const meta = [
        el.getAttribute('placeholder') ?? '',
        el.getAttribute('data-placeholder') ?? '',
        el.getAttribute('aria-label') ?? '',
        el.getAttribute('title') ?? '',
        el.textContent ?? '',
      ].join(' ').toLowerCase();
      if (/标题|title|headline/.test(meta)) return true;
      if ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && typeof el.maxLength === 'number' && el.maxLength > 0 && el.maxLength <= 60) {
        return true;
      }
      const rect = el.getBoundingClientRect();
      if ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && rect.height <= 56) return true;
      return false;
    };

    const isUnsafePopupElement = (el: HTMLElement | null): boolean => {
      if (!el) return false;
      if (el instanceof HTMLAnchorElement && !!el.href) return true;
      if (el.hasAttribute('href') || el.getAttribute('role') === 'link') return true;
      const anchor = el.closest('a[href], [role="link"], [href]');
      return !!anchor;
    };

    const isEditable = (node: Element | null): node is HTMLElement => {
      if (!(node instanceof HTMLElement) || !isVisible(node)) return false;
      if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) {
        return !node.disabled && !node.readOnly && !isTitleLike(node);
      }
      return (node.getAttribute('contenteditable') === 'true' || node.getAttribute('role') === 'textbox') && !isTitleLike(node);
    };

    const normalizeEditable = (node: Element | null): HTMLElement | null => {
      if (!(node instanceof HTMLElement)) return null;
      const closest = node.closest('input, textarea, [contenteditable="true"], [role="textbox"]') as HTMLElement | null;
      const target = closest ?? node;
      return isEditable(target) ? target : null;
    };

    const scoreTopCandidate = (candidate: HTMLElement): number => {
      const rect = candidate.getBoundingClientRect();
      const meta = `${candidate.textContent ?? ''} ${candidate.getAttribute('aria-label') ?? ''} ${candidate.getAttribute('placeholder') ?? ''} ${candidate.getAttribute('data-placeholder') ?? ''}`.toLowerCase();
      let score = rect.top + rect.left * 0.15;
      if (meta.includes('分享此刻的想法')) score -= 200;
      if (candidate === document.activeElement) score -= 300;
      if (rect.width > 200) score -= 50;
      if (candidate.getAttribute('contenteditable') === 'true') score -= 300;
      if (candidate instanceof HTMLInputElement || candidate instanceof HTMLTextAreaElement) score += 400;
      if (isTitleLike(candidate)) score += 10_000;
      return score;
    };

    const findEditor = (): HTMLElement | null => {
      const active = normalizeEditable(document.activeElement);
      if (active && isInTopComposerRegion(active) && active.getAttribute('contenteditable') === 'true' && !isTitleLike(active)) {
        return active;
      }

      const matches = Array.from(document.querySelectorAll(selector))
        .map((candidate) => normalizeEditable(candidate))
        .filter((candidate): candidate is HTMLElement =>
          !!candidate &&
          isInTopComposerRegion(candidate) &&
          candidate.getAttribute('contenteditable') === 'true' &&
          !isTitleLike(candidate),
        );

      return matches.sort((left, right) => scoreTopCandidate(left) - scoreTopCandidate(right))[0] ?? null;
    };

    const fillEditor = (editor: HTMLElement): Promise<boolean> => new Promise((done) => {
      const normalizedText = text.replace(/\s+/g, ' ').trim();
      editor.focus();

      if (editor instanceof HTMLInputElement || editor instanceof HTMLTextAreaElement) {
        const proto = editor instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(editor, text);
        else editor.value = text;
        editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
        editor.dispatchEvent(new Event('change', { bubbles: true }));
        setTimeout(() => done((editor.value ?? '').replace(/\s+/g, ' ').trim().includes(normalizedText)), 250);
        return;
      }

      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(editor);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      try {
        document.execCommand('delete', false);
      } catch {
        editor.textContent = '';
      }

      let inserted = false;
      try {
        inserted = document.execCommand('insertText', false, text);
      } catch {
        inserted = false;
      }

      if (!inserted) {
        try {
          const dt = new DataTransfer();
          dt.setData('text/plain', text);
          editor.dispatchEvent(new ClipboardEvent('paste', {
            bubbles: true,
            cancelable: true,
            clipboardData: dt,
          }));
        } catch {
          // ignore and fall through
        }
      }

      setTimeout(() => {
        const latest = (editor.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (latest.includes(normalizedText)) {
          done(true);
          return;
        }

        editor.textContent = text;
        try {
          editor.dispatchEvent(new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: 'insertText',
            data: text,
          }));
        } catch {
          editor.dispatchEvent(new Event('beforeinput', { bubbles: true, cancelable: true }));
        }
        try {
          editor.dispatchEvent(new InputEvent('input', {
            bubbles: true,
            inputType: 'insertText',
            data: text,
          }));
        } catch {
          editor.dispatchEvent(new Event('input', { bubbles: true }));
        }

        setTimeout(() => {
          const afterFallback = (editor.textContent ?? '').replace(/\s+/g, ' ').trim();
          done(afterFallback.includes(normalizedText));
        }, 250);
      }, 250);
    });

    const clickComposerContainer = (
      target: HTMLElement,
      hotspot?: { x: number; y: number },
    ) => {
      if (isUnsafePopupElement(target)) return;
      target.focus();
      const rect = target.getBoundingClientRect();
      const x = hotspot?.x ?? (rect.left + Math.min(Math.max(rect.width * 0.15, 48), Math.max(72, rect.width * 0.22)));
      const y = hotspot?.y ?? (rect.top + rect.height / 2);
      const shared = {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        screenX: x,
        screenY: y,
        view: window,
      };

      target.dispatchEvent(new PointerEvent('pointerover', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mouseover', { ...shared, button: 0 }));
      target.dispatchEvent(new PointerEvent('pointermove', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mousemove', { ...shared, button: 0 }));
      target.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      target.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      target.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));

      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
      target.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    };

    const findPlaceholderComposer = (): { container: HTMLElement; hotspot: { x: number; y: number } } | null => {
      const matches = Array.from(document.querySelectorAll<HTMLElement>('div, span, p'))
        .filter((candidate) => {
          if (!isVisible(candidate) || !isInTopComposerRegion(candidate)) return false;
          const text = normalizeText(candidate.textContent);
          return text.includes('分享此刻的想法');
        });

      const cards: Array<{ container: HTMLElement; hotspot: { x: number; y: number } }> = [];
      for (const match of matches) {
        let current: HTMLElement | null = match;
        let depth = 0;
        const hotspotRect = match.getBoundingClientRect();
        const hotspot = {
          x: hotspotRect.left + Math.min(Math.max(hotspotRect.width * 0.18, 28), hotspotRect.width * 0.5),
          y: hotspotRect.top + hotspotRect.height / 2,
        };
        while (current && depth < 6) {
          if (isVisible(current) && isInTopComposerRegion(current) && !isUnsafePopupElement(current)) {
            const rect = current.getBoundingClientRect();
            if (rect.width >= 420 && rect.height >= 48 && rect.height <= 180) {
              cards.push({ container: current, hotspot });
            }
          }
          current = current.parentElement;
          depth += 1;
        }
      }

      const uniqueCards = Array.from(
        new Map(cards.map((item) => [item.container, item])).values(),
      );
      return uniqueCards
        .sort((left, right) => {
          const l = left.container.getBoundingClientRect();
          const r = right.container.getBoundingClientRect();
          const leftScore = l.top + l.left * 0.1 - l.width * 0.2;
          const rightScore = r.top + r.left * 0.1 - r.width * 0.2;
          return leftScore - rightScore;
        })[0] ?? null;
    };

    const findActionButton = (matcher: (text: string) => boolean, opts?: { topOnly?: boolean }): HTMLElement | null => {
      const topOnly = opts?.topOnly ?? false;
      const candidates = Array.from(document.querySelectorAll<HTMLElement>('button, [role="button"], [tabindex], div, span'));
      const filtered = candidates.filter((candidate) => {
        if (!isVisible(candidate) || isUnsafePopupElement(candidate)) return false;
        if (topOnly && !isInTopComposerRegion(candidate)) return false;
        const text = normalizeText(`${candidate.innerText} ${candidate.getAttribute('aria-label')} ${candidate.getAttribute('data-tooltip')}`);
        if (!matcher(text)) return false;
        const rect = candidate.getBoundingClientRect();
        return rect.width >= 36 && rect.height >= 24;
      });

      return filtered
        .sort((left, right) => {
          const l = left.getBoundingClientRect();
          const r = right.getBoundingClientRect();
          const leftText = normalizeText(`${left.innerText} ${left.getAttribute('aria-label')} ${left.getAttribute('data-tooltip')}`);
          const rightText = normalizeText(`${right.innerText} ${right.getAttribute('aria-label')} ${right.getAttribute('data-tooltip')}`);
          let leftScore = l.top + l.left * 0.1;
          let rightScore = r.top + r.left * 0.1;
          if (leftText.includes('发想法')) leftScore -= 800;
          if (rightText.includes('发想法')) rightScore -= 800;
          return leftScore - rightScore;
        })[0] ?? null;
    };

    const findThoughtEntry = (): HTMLElement | null =>
      findActionButton((text) => text === '发想法' || text === '写想法' || text.includes('发想法') || text.includes('写想法'));

    const poll = () => {
      const editor = findEditor();
      if (editor) {
        void fillEditor(editor).then(resolve);
        return;
      }

      if (Date.now() - lastOpenActionAt > 900) {
        const thoughtEntry = findThoughtEntry();
        if (thoughtEntry) {
          lastOpenActionAt = Date.now();
          clickComposerContainer(thoughtEntry);
        } else {
          const placeholderComposer = findPlaceholderComposer();
          if (placeholderComposer) {
            lastOpenActionAt = Date.now();
            clickComposerContainer(placeholderComposer.container, placeholderComposer.hotspot);
          }
        }

      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 100);
    };

    poll();
  });
}

function mainWorldUploadZhihuThoughtImages(
  dataUrls: readonly string[],
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    const editorSelector = '.WritePinV2-Form .public-DraftEditor-content[contenteditable="true"], .WritePinV2-Form .DraftEditor-editorContainer div[contenteditable="true"]';
    const inputSelector = '.WritePinV2-Form input[type="file"][accept*="image"], .WritePinToolbar input[type="file"][accept*="image"]';
    const imageButtonSelector = '.WritePinToolbar button';
    const previewSelector = '.WritePinV2-Form img, .WritePinV2-Form [style*="background-image"], .WritePinV2-Form [class*="Upload"] img';

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const dataUrlToFile = (dataUrl: string, filename: string): File => {
      const [header, data] = dataUrl.split(',');
      const mime = header.match(/:(.*?);/)?.[1] ?? 'application/octet-stream';
      const binary = atob(data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return new File([bytes], filename, { type: mime });
    };

    const hasPreview = (): boolean =>
      Array.from(document.querySelectorAll(previewSelector))
        .some((candidate) => candidate instanceof HTMLElement && isVisible(candidate));

    const tryPaste = (): boolean => {
      const editor = document.querySelector(editorSelector);
      if (!(editor instanceof HTMLElement) || !isVisible(editor)) return false;
      editor.focus();
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(editor);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      try {
        const dt = new DataTransfer();
        dataUrls.forEach((url, index) => dt.items.add(dataUrlToFile(url, `zhihu-thought-${index}.png`)));
        const pasteEvent = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt });
        editor.dispatchEvent(pasteEvent);
        try {
          editor.dispatchEvent(new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: 'insertFromPaste',
            dataTransfer: dt,
          }));
        } catch {
          // ignore unsupported payloads
        }
        return true;
      } catch {
        return false;
      }
    };

    const inject = (): boolean => {
      const inputs = Array.from(document.querySelectorAll(inputSelector))
        .filter((candidate): candidate is HTMLInputElement => candidate instanceof HTMLInputElement && !candidate.disabled);
      const input = inputs[inputs.length - 1] ?? null;
      if (!input) return false;
      const dt = new DataTransfer();
      dataUrls.forEach((url, index) => dt.items.add(dataUrlToFile(url, `zhihu-thought-${index}.png`)));
      input.files = dt.files;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    };

    const clickImageButton = () => {
      const buttons = Array.from(document.querySelectorAll(imageButtonSelector))
        .filter((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate));
      const imageButton = buttons.find((button) => /Image24/.test(button.innerHTML) || /图片|image/i.test(button.innerText));
      if (!imageButton) return;
      imageButton.click();
    };

    const poll = () => {
      if (hasPreview()) {
        resolve(true);
        return;
      }
      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }

      if (tryPaste()) {
        setTimeout(() => {
          if (hasPreview()) {
            resolve(true);
            return;
          }
          if (inject()) {
            setTimeout(() => resolve(hasPreview()), 1200);
            return;
          }
          clickImageButton();
          setTimeout(() => {
            if (inject()) {
              setTimeout(() => resolve(hasPreview()), 1200);
              return;
            }
            setTimeout(poll, 300);
          }, 300);
        }, 600);
        return;
      }

      if (inject()) {
        setTimeout(() => resolve(hasPreview()), 1200);
        return;
      }
      clickImageButton();
      setTimeout(poll, 300);
    };

    poll();
  });
}

function mainWorldUploadBaijiahaoDynamicImages(
  dataUrls: readonly string[],
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    let latestInputSnapshot: HTMLInputElement[] = [];
    let observedInput: HTMLInputElement | null = null;
    let triggerClickedAt = 0;
    let observerStarted = false;

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const textOf = (el: Element | null): string =>
      el instanceof HTMLElement ? `${el.innerText} ${el.getAttribute('aria-label') ?? ''}`.trim() : '';

    const dataUrlToFile = (dataUrl: string, filename: string): File => {
      const [header, data] = dataUrl.split(',');
      const mime = header.match(/:(.*?);/)?.[1] ?? 'application/octet-stream';
      const binary = atob(data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return new File([bytes], filename, { type: mime });
    };

    const click = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      el.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      el.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      el.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      el.click();
    };

    const getCandidateInputs = (): HTMLInputElement[] =>
      Array.from(document.querySelectorAll('input[type="file"]'))
        .filter((candidate): candidate is HTMLInputElement => candidate instanceof HTMLInputElement && !candidate.disabled)
        .filter((candidate) => {
          const accept = candidate.accept.toLowerCase();
          return accept === '' || accept.includes('image');
        });

    const startInputObserver = () => {
      if (observerStarted) return;
      const root = document.body ?? document.documentElement;
      if (!root) return;
      observerStarted = true;
      const observer = new MutationObserver(() => {
        const inputs = getCandidateInputs();
        observedInput = inputs[inputs.length - 1] ?? observedInput;
      });
      observer.observe(root, { childList: true, subtree: true });
    };

    const inject = (): boolean => {
      const inputs = getCandidateInputs();
      const spawned = inputs.filter((candidate) => !latestInputSnapshot.includes(candidate));
      const input = observedInput ?? spawned[spawned.length - 1] ?? inputs[inputs.length - 1] ?? null;
      if (!input) return false;
      const dt = new DataTransfer();
      dataUrls.forEach((url, index) => dt.items.add(dataUrlToFile(url, `baijiahao-dynamic-${index}.png`)));
      input.files = dt.files;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      observedInput = null;
      return true;
    };

    const findUploadTrigger = (): HTMLElement | null => {
      const labels = Array.from(document.querySelectorAll('div, span, label'))
        .filter((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate))
        .filter((candidate) => /上传图片/.test(textOf(candidate)));

      for (const label of labels) {
        const row = label.closest('div')?.parentElement ?? label.parentElement;
        if (!row) continue;
        const candidates = Array.from(row.querySelectorAll('div, button, span'))
          .filter((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate))
          .filter((candidate) => {
            if (candidate === label) return false;
            const rect = candidate.getBoundingClientRect();
            return rect.width >= 36 && rect.width <= 220 && rect.height >= 36 && rect.height <= 160;
          })
          .sort((left, right) => {
            const leftRect = left.getBoundingClientRect();
            const rightRect = right.getBoundingClientRect();
            return Math.abs(leftRect.left - label.getBoundingClientRect().right) - Math.abs(rightRect.left - label.getBoundingClientRect().right);
          });

        const direct = candidates.find((candidate) => /\+/.test(textOf(candidate)) || candidate.querySelector('svg'));
        if (direct) return direct;
        if (candidates[0]) return candidates[0];
      }

      return null;
    };

    const poll = () => {
      startInputObserver();

      if (inject()) {
        setTimeout(() => resolve(true), 1000);
        return;
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }

      if (Date.now() - triggerClickedAt > 700) {
        const trigger = findUploadTrigger();
        if (trigger) {
          latestInputSnapshot = getCandidateInputs();
          click(trigger);
          triggerClickedAt = Date.now();
        }
      }

      setTimeout(poll, 200);
    };

    poll();
  });
}

function mainWorldFillWechatPostEditor(
  title: string,
  body: string,
  htmlText: string,
  waitMs: number,
): Promise<{ titleFilled: boolean; bodyFilled: boolean }> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' && rect.width > 0 && rect.height > 0;
    };

    const setTextField = (el: HTMLInputElement | HTMLTextAreaElement, value: string): boolean => {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, value);
      else el.value = value;
      const tracker = (el as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
      if (tracker) tracker.setValue('');
      el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: value }));
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    };

    const fillProseMirror = (el: HTMLElement): boolean => {
      const ownerDoc = el.ownerDocument;
      const ownerWin = ownerDoc.defaultView ?? window;
      el.focus();
      const selection = ownerWin.getSelection();
      if (selection) {
        const range = ownerDoc.createRange();
        range.selectNodeContents(el);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      ownerDoc.execCommand('delete', false);
      el.innerHTML = '<p><br class="ProseMirror-trailingBreak"></p>';

      if (selection) {
        const range = ownerDoc.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      try {
        const dt = new DataTransfer();
        dt.setData('text/plain', body);
        if (htmlText) dt.setData('text/html', htmlText);
        el.dispatchEvent(new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        }));
      } catch {
        // Fall through.
      }

      const normalizedBody = body.replace(/\s+/g, ' ').trim();
      if ((el.textContent ?? '').replace(/\s+/g, ' ').trim().includes(normalizedBody.slice(0, 8))) return true;
      if (htmlText && ownerDoc.execCommand('insertHTML', false, htmlText)) return true;
      if (ownerDoc.execCommand('insertText', false, body)) return true;
      return false;
    };

    const poll = (): void => {
      const titleTarget = title.trim()
        ? Array.from(document.querySelectorAll('textarea#title'))
            .find((candidate): candidate is HTMLTextAreaElement => candidate instanceof HTMLTextAreaElement && isVisible(candidate)) ?? null
        : null;
      const bodyTarget = Array.from(document.querySelectorAll('div.ProseMirror[contenteditable="true"]'))
        .find((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate)) ?? null;

      if ((!title || titleTarget) && bodyTarget) {
        const titleOk = !title || (titleTarget ? setTextField(titleTarget, title) : false);
        const bodyOk = fillProseMirror(bodyTarget);
        resolve({ titleFilled: titleOk, bodyFilled: bodyOk });
        return;
      }

      if (Date.now() - start > waitMs) {
        resolve({ titleFilled: !title?.trim(), bodyFilled: false });
        return;
      }

      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldFillRedditPostEditor(
  title: string,
  body: string,
  waitMs: number,
): Promise<{ titleFilled: boolean; bodyFilled: boolean }> {
  return new Promise((resolve) => {
    const start = Date.now();

    type WritableTarget = HTMLElement & {
      value?: string;
      disabled?: boolean;
      readOnly?: boolean;
    };

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const normalizeText = (value: string | null | undefined): string =>
      (value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

    const resolveShadowWritable = (candidate: Element | null): WritableTarget | null => {
      if (!(candidate instanceof HTMLElement)) return null;
      if (candidate.shadowRoot) {
        const fromShadow = candidate.shadowRoot.querySelector('textarea, input, [contenteditable="true"], [role="textbox"]');
        if (fromShadow instanceof HTMLElement && isVisible(fromShadow)) return fromShadow as WritableTarget;
      }
      const closest = candidate.closest('textarea, input, [contenteditable="true"], [role="textbox"]') as WritableTarget | null;
      if (closest && isVisible(closest)) return closest;
      if ('value' in candidate && typeof (candidate as WritableTarget).value === 'string' && isVisible(candidate)) return candidate as WritableTarget;
      return null;
    };

    const readMeta = (el: Element | null): string =>
      el instanceof HTMLElement
        ? [
            el.innerText ?? '',
            el.textContent ?? '',
            el.getAttribute('placeholder') ?? '',
            el.getAttribute('aria-label') ?? '',
            el.getAttribute('name') ?? '',
          ].join(' ')
        : '';

    const click = (target: HTMLElement): void => {
      const clickable = target.closest('button, a, [role="button"], [tabindex], label, div') as HTMLElement | null ?? target;
      clickable.focus();
      const rect = clickable.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: clickable.ownerDocument.defaultView ?? window, clientX: x, clientY: y, screenX: x, screenY: y };
      clickable.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      clickable.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      clickable.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      clickable.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      clickable.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      clickable.click();
    };

    const fill = (el: WritableTarget, text: string): boolean => {
      const ownerDoc = el.ownerDocument;
      const ownerWin = ownerDoc.defaultView ?? window;

      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, text);
        else el.value = text;
        const tracker = (el as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
        if (tracker) tracker.setValue('');
        el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return normalizeText(el.value).includes(normalizeText(text).slice(0, 6));
      }

      if ('value' in el && typeof el.value === 'string') {
        try {
          el.value = text;
        } catch {
          // Continue with contenteditable path.
        }
        el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return normalizeText(String(el.value ?? '')).includes(normalizeText(text).slice(0, 6));
      }

      el.focus();
      const selection = ownerWin.getSelection();
      if (selection) {
        const range = ownerDoc.createRange();
        range.selectNodeContents(el);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      try {
        ownerDoc.execCommand('delete', false);
      } catch {
        el.textContent = '';
      }
      let inserted = false;
      try {
        inserted = ownerDoc.execCommand('insertText', false, text);
      } catch {
        inserted = false;
      }
      if (!inserted) el.textContent = text;
      el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      return normalizeText(el.textContent).includes(normalizeText(text).slice(0, 6));
    };

    const findTitle = (): WritableTarget | null => {
      const candidates = Array.from(document.querySelectorAll('shreddit-title, faceplate-textarea-input, textarea, input, div'))
        .filter((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate))
        .filter((candidate) => /title/.test(normalizeText(readMeta(candidate))))
        .map((candidate) => resolveShadowWritable(candidate))
        .filter((candidate): candidate is WritableTarget => !!candidate);
      return candidates.sort((left, right) => left.getBoundingClientRect().top - right.getBoundingClientRect().top)[0] ?? null;
    };

    const findBody = (): WritableTarget | null => {
      const candidates = Array.from(document.querySelectorAll('faceplate-textarea-input, div[slot="rte"], textarea, [contenteditable="true"], [role="textbox"]'))
        .filter((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate))
        .filter((candidate) => /body text|optional|rte/.test(normalizeText(readMeta(candidate))) || !!candidate.closest('[slot="rte"]'))
        .map((candidate) => resolveShadowWritable(candidate))
        .filter((candidate): candidate is WritableTarget => !!candidate);
      if (candidates.length > 0) return candidates.sort((left, right) => left.getBoundingClientRect().top - right.getBoundingClientRect().top)[0] ?? null;

      const slotRte = document.querySelector('div[slot="rte"]');
      if (slotRte instanceof HTMLElement && isVisible(slotRte)) {
        click(slotRte);
        const active = resolveShadowWritable(document.activeElement);
        if (active) return active;
      }

      return null;
    };

    const poll = (): void => {
      const titleTarget = findTitle();
      const bodyTarget = findBody();
      const titleFilled = !!titleTarget && fill(titleTarget, title);
      const bodyFilled = !!bodyTarget && fill(bodyTarget, body);

      if (titleFilled && bodyFilled) {
        resolve({ titleFilled, bodyFilled });
        return;
      }

      if (Date.now() - start > waitMs) {
        resolve({ titleFilled, bodyFilled });
        return;
      }

      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldFillDoubanComposer(
  text: string,
  htmlText: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    const normalizedExpected = (() => {
      if (htmlText.trim()) {
        const probe = document.createElement('div');
        probe.innerHTML = htmlText;
        const plain = (probe.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (plain) return plain;
      }
      return text.replace(/\s+/g, ' ').trim();
    })();
    const expectedProbe = normalizedExpected.slice(0, Math.min(24, normalizedExpected.length));

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const click = (target: HTMLElement): void => {
      const clickable = target.closest('button, a, [role="button"], [tabindex], label, div') as HTMLElement | null ?? target;
      clickable.focus();
      const rect = clickable.getBoundingClientRect();
      const x = rect.left + Math.min(Math.max(rect.width * 0.25, 16), Math.max(rect.width - 16, 16));
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      clickable.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      clickable.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      clickable.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      clickable.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      clickable.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      clickable.click();
    };

    const createPasteEvent = (dt: DataTransfer): Event => {
      try {
        return new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        });
      } catch {
        const event = new Event('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'clipboardData', { value: dt });
        Object.defineProperty(event, 'dataTransfer', { value: dt });
        return event;
      }
    };

    const plainFallbackText = normalizedExpected || text.replace(/\s+/g, ' ').trim();

    const fillTextarea = (el: HTMLTextAreaElement | HTMLInputElement): boolean => {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, plainFallbackText);
      else el.value = plainFallbackText;
      const tracker = (el as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
      if (tracker) tracker.setValue('');
      el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: plainFallbackText }));
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: plainFallbackText }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return (el.value ?? '').replace(/\s+/g, ' ').trim().includes((expectedProbe || plainFallbackText.slice(0, 6)));
    };

    const fillEditable = (el: HTMLElement): Promise<boolean> => new Promise((innerResolve) => {
      const plainText = normalizedExpected || text.replace(/\s+/g, ' ').trim();
      const normalizeCurrent = (): string => (el.textContent ?? '').replace(/\s+/g, ' ').trim();

      const clearEditable = (): void => {
        el.focus();
        const selection = window.getSelection();
        if (selection) {
          const range = document.createRange();
          range.selectNodeContents(el);
          selection.removeAllRanges();
          selection.addRange(range);
        }
        try {
          document.execCommand('delete', false);
        } catch {
          el.textContent = '';
        }
      };

      const checkFilled = (): boolean => {
        const current = normalizeCurrent();
        return current.includes(expectedProbe || plainFallbackText.slice(0, 6));
      };

      const finalizeFallback = (): void => {
        clearEditable();
        let inserted = false;

        if (htmlText.trim()) {
          try {
            inserted = document.execCommand('insertHTML', false, htmlText);
          } catch {
            inserted = false;
          }
        }

        if (!inserted) {
          clearEditable();
          try {
            inserted = document.execCommand('insertText', false, plainFallbackText);
          } catch {
            inserted = false;
          }
        }

        if (!inserted) {
          clearEditable();
          el.textContent = plainFallbackText;
        }

        el.dispatchEvent(new InputEvent('beforeinput', {
          bubbles: true,
          cancelable: true,
          inputType: htmlText.trim() ? 'insertFromPaste' : 'insertText',
          data: plainFallbackText,
        }));
        el.dispatchEvent(new InputEvent('input', {
          bubbles: true,
          inputType: htmlText.trim() ? 'insertFromPaste' : 'insertText',
          data: plainFallbackText,
        }));
        innerResolve(checkFilled());
      };

      const waitForPasteResult = (timeoutMs: number): void => {
        const startedAt = Date.now();
        const poll = () => {
          if (checkFilled()) {
            innerResolve(true);
            return;
          }
          if (Date.now() - startedAt > timeoutMs) {
            finalizeFallback();
            return;
          }
          setTimeout(poll, 60);
        };
        poll();
      };

      clearEditable();

      if (htmlText.trim()) {
        try {
          const dt = new DataTransfer();
          dt.setData('text/plain', plainText);
          dt.setData('text/html', htmlText);
          el.dispatchEvent(createPasteEvent(dt));
          waitForPasteResult(1200);
          return;
        } catch {
          // Fall through to the generic fallback chain below.
        }
      }

      finalizeFallback();
    });

    const openComposer = (): void => {
      const trigger = Array.from(document.querySelectorAll('a, button, div, span'))
        .find((candidate): candidate is HTMLElement => {
          if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
          const label = `${candidate.innerText ?? ''} ${candidate.getAttribute('aria-label') ?? ''}`;
          return /说句话|写评论|此刻你想要分享|分享/.test(label);
        });
      if (trigger) click(trigger);
    };

    const findComposer = (): HTMLTextAreaElement | HTMLInputElement | HTMLElement | null => {
      const editable = Array.from(document.querySelectorAll('div.DRE-inputor.DRE-root[contenteditable="true"][data-lexical-editor="true"], .ProseMirror[contenteditable="true"], div[role="textbox"], div[contenteditable="true"][data-placeholder*="此刻你想要分享"], div[contenteditable="true"][placeholder*="此刻你想要分享"], div[contenteditable="true"]'))
        .filter((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate))
        .sort((left, right) => {
          let leftScore = left.getBoundingClientRect().top - 0 + left.getBoundingClientRect().left;
          let rightScore = right.getBoundingClientRect().top - 0 + right.getBoundingClientRect().left;
          if (left.matches('div.DRE-inputor.DRE-root[data-lexical-editor="true"]')) leftScore -= 1500;
          if (right.matches('div.DRE-inputor.DRE-root[data-lexical-editor="true"]')) rightScore -= 1500;
          const leftRect = left.getBoundingClientRect();
          const rightRect = right.getBoundingClientRect();
          return leftScore - rightScore || leftRect.top - rightRect.top || leftRect.left - rightRect.left;
        })[0] ?? null;
      if (editable) return editable;

      const explicit = Array.from(document.querySelectorAll('textarea#isay-cont, textarea[placeholder*="此刻你想要分享"], textarea[placeholder*="分享"], input[placeholder*="此刻你想要分享"]'))
        .find((candidate): candidate is HTMLTextAreaElement | HTMLInputElement =>
          (candidate instanceof HTMLTextAreaElement || candidate instanceof HTMLInputElement) &&
          isVisible(candidate) &&
          !candidate.disabled &&
          !candidate.readOnly,
        );
      if (explicit) return explicit;

      const placeholder = Array.from(document.querySelectorAll('textarea, input, div, span, p'))
        .find((candidate): candidate is HTMLElement => {
          if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
          return /此刻你想要分享|分享/.test(candidate.innerText ?? candidate.getAttribute('placeholder') ?? '');
        });
      if (placeholder) {
        click(placeholder);
        const active = document.activeElement;
        if (active instanceof HTMLElement && (active.getAttribute('contenteditable') === 'true' || active.getAttribute('role') === 'textbox' || /\bProseMirror\b/.test(active.className)) && isVisible(active)) {
          return active;
        }
        if ((active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) && isVisible(active) && !active.disabled && !active.readOnly) {
          return active;
        }
        const nearbyEditable = placeholder.closest('div')?.querySelector('div[contenteditable="true"], [role="textbox"][contenteditable="true"]');
        if (nearbyEditable instanceof HTMLElement && isVisible(nearbyEditable)) {
          return nearbyEditable;
        }
      }
      return null;
    };

    const poll = (): void => {
      openComposer();
      const composer = findComposer();
      if (composer) {
        if (composer instanceof HTMLTextAreaElement || composer instanceof HTMLInputElement) {
          resolve(fillTextarea(composer));
        } else {
          void fillEditable(composer).then(resolve);
        }
        return;
      }
      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldFillZsxqComposer(
  text: string,
  successSelector: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    let clickedAt = 0;

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const click = (target: HTMLElement): void => {
      const clickable = target.closest('button, a, [role="button"], [tabindex], label, div') as HTMLElement | null ?? target;
      clickable.focus();
      const rect = clickable.getBoundingClientRect();
      const x = rect.left + Math.min(Math.max(rect.width * 0.25, 16), Math.max(rect.width - 16, 16));
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      clickable.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      clickable.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      clickable.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      clickable.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      clickable.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      clickable.click();
    };

    const fill = (target: HTMLElement): boolean => {
      target.focus();
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(target);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      try {
        document.execCommand('delete', false);
      } catch {
        target.textContent = '';
      }
      let inserted = false;
      try {
        inserted = document.execCommand('insertText', false, text);
      } catch {
        inserted = false;
      }
      if (!inserted) target.textContent = text;
      target.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      target.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      return (target.textContent ?? '').replace(/\s+/g, ' ').trim().includes(text.replace(/\s+/g, ' ').trim().slice(0, 6));
    };

    const findComposer = (): HTMLElement | null => {
      const explicit = Array.from(document.querySelectorAll(successSelector))
        .find((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate));
      if (explicit) return explicit;

      return Array.from(document.querySelectorAll('div, span, p, button'))
        .find((candidate): candidate is HTMLElement => {
          if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
          return /点击发表主题|发表主题/.test(candidate.innerText ?? candidate.textContent ?? '');
        }) ?? null;
    };

    const poll = (): void => {
      const composer = Array.from(document.querySelectorAll(successSelector))
        .find((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate));
      if (composer) {
        resolve(fill(composer));
        return;
      }

      const placeholder = findComposer();
      if (placeholder && Date.now() - clickedAt > 600) {
        clickedAt = Date.now();
        click(placeholder);
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldFillXiaohongshuComposer(
  text: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    const normalizedTarget = text.replace(/\s+/g, ' ').trim();
    const probe = normalizedTarget.slice(0, Math.min(24, normalizedTarget.length));

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const score = (el: HTMLElement): number => {
      const rect = el.getBoundingClientRect();
      const meta = [
        el.getAttribute('placeholder') ?? '',
        el.getAttribute('data-placeholder') ?? '',
        el.getAttribute('aria-label') ?? '',
        el.textContent ?? '',
      ].join(' ');
      let value = 0;
      value -= Math.min(rect.width, 1200);
      value -= Math.min(rect.height * 2, 800);
      value += rect.top;
      if (/正文|描述|内容/.test(meta)) value -= 1000;
      return value;
    };

    const findComposer = (): HTMLElement | null => {
      return Array.from(document.querySelectorAll('textarea, div[contenteditable="true"], [role="textbox"][contenteditable="true"]'))
        .filter((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate))
        .sort((a, b) => score(a) - score(b))[0] ?? null;
    };

    const poll = () => {
      const composer = findComposer();
      if (composer) {
        if (composer instanceof HTMLTextAreaElement) {
          const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
          if (setter) setter.call(composer, text);
          else composer.value = text;
          composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
          composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
          composer.dispatchEvent(new Event('change', { bubbles: true }));
          resolve((composer.value ?? '').replace(/\s+/g, ' ').trim().includes(probe));
          return;
        }

        composer.focus();
        const selection = window.getSelection();
        if (selection) {
          const range = document.createRange();
          range.selectNodeContents(composer);
          selection.removeAllRanges();
          selection.addRange(range);
        }
        try {
          document.execCommand('delete', false);
        } catch {
          composer.textContent = '';
        }
        let inserted = false;
        try {
          inserted = document.execCommand('insertText', false, text);
        } catch {
          inserted = false;
        }
        if (!inserted) composer.textContent = text;
        composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
        composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
        composer.dispatchEvent(new Event('change', { bubbles: true }));
        resolve((composer.textContent ?? '').replace(/\s+/g, ' ').trim().includes(probe));
        return;
      }
      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldFillZsxqArticle(
  title: string,
  body: string,
  html: string,
  waitMs: number,
): Promise<{ titleFilled: boolean; bodyFilled: boolean }> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' && rect.width > 0 && rect.height > 0;
    };

    const setInputValue = (el: HTMLInputElement, value: string): boolean => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (setter) setter.call(el, value);
      else el.value = value;
      const tracker = (el as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
      if (tracker) tracker.setValue('');
      el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: value }));
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return (el.value ?? '').trim() === value.trim();
    };

    const fillEditor = (el: HTMLElement): boolean => {
      const doc = el.ownerDocument;
      const win = doc.defaultView ?? window;
      el.focus();
      const selection = win.getSelection();
      if (selection) {
        const range = doc.createRange();
        range.selectNodeContents(el);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      doc.execCommand('delete', false);
      if (selection) {
        const range = doc.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      el.innerHTML = html.trim() || `<p>${body.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`;
      el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertFromPaste', data: body }));
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: body }));
      return (el.textContent ?? '').replace(/\s+/g, ' ').trim().length > 0;
    };

    const poll = () => {
      const titleInput = Array.from(document.querySelectorAll('input[placeholder*="请在这里输入标题"], input[placeholder*="标题"]'))
        .find((candidate): candidate is HTMLInputElement => candidate instanceof HTMLInputElement && isVisible(candidate)) ?? null;
      const bodyEditor = Array.from(document.querySelectorAll('div.ql-editor[contenteditable="true"], div[contenteditable="true"][data-placeholder*="从这里开始输入正文"]'))
        .find((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate)) ?? null;
      if ((!title.trim() || titleInput) && bodyEditor) {
        const titleFilled = !title.trim() || (titleInput ? setInputValue(titleInput, title) : false);
        const bodyFilled = fillEditor(bodyEditor);
        resolve({ titleFilled, bodyFilled });
        return;
      }
      if (Date.now() - start > waitMs) {
        resolve({ titleFilled: !title.trim(), bodyFilled: false });
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldFillTitleField(selector: string, text: string, waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    const normalizedTarget = text.replace(/\s+/g, ' ').trim();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      if (el instanceof HTMLBodyElement) {
        const ownerWin = el.ownerDocument.defaultView;
        const frameEl = ownerWin?.frameElement;
        if (frameEl instanceof HTMLElement) {
          const frameStyle = ownerWin?.parent?.getComputedStyle(frameEl) ?? window.getComputedStyle(frameEl);
          const frameRect = frameEl.getBoundingClientRect();
          return frameStyle.display !== 'none' && frameStyle.visibility !== 'hidden' && frameStyle.opacity !== '0' && frameRect.width > 0 && frameRect.height > 0;
        }
        return el.ownerDocument.documentElement.clientWidth > 0 && el.ownerDocument.documentElement.clientHeight > 0;
      }
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const isWritable = (el: HTMLElement): boolean => {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        return !el.disabled && !el.readOnly;
      }
      if ('value' in el && typeof (el as HTMLInputElement & { value?: unknown }).value === 'string') {
        const writableCandidate = el as HTMLElement & { disabled?: boolean; readOnly?: boolean };
        return !writableCandidate.disabled && !writableCandidate.readOnly;
      }
      return el.getAttribute('contenteditable') === 'true' || el.getAttribute('role') === 'textbox';
    };

    const normalizeWritable = (el: HTMLElement): HTMLElement | null => {
      if (el.matches('body[contenteditable="true"]')) return el;
      const fromClosest = el.closest('input, textarea, [contenteditable="true"], [role="textbox"]') as HTMLElement | null;
      if (fromClosest) return fromClosest;
      const shadowRoot = el.shadowRoot ?? null;
      if (shadowRoot) {
        const shadowWritable = shadowRoot.querySelector('input, textarea, body[contenteditable="true"], [contenteditable="true"], [role="textbox"]');
        if (shadowWritable instanceof HTMLElement) return shadowWritable;
      }
      if ('value' in el && typeof (el as HTMLInputElement & { value?: unknown }).value === 'string') return el;
      return el;
    };

    const readValue = (el: HTMLElement): string => {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        return el.value ?? '';
      }
      if ('value' in el && typeof (el as HTMLInputElement & { value?: unknown }).value === 'string') {
        return String((el as HTMLInputElement & { value: string }).value ?? '');
      }
      return el.textContent ?? '';
    };

    const scoreTitleCandidate = (el: HTMLElement): number => {
      const rect = el.getBoundingClientRect();
      const meta = [
        el.getAttribute('placeholder') ?? '',
        el.getAttribute('data-placeholder') ?? '',
        el.getAttribute('aria-label') ?? '',
        el.getAttribute('title') ?? '',
        el.textContent ?? '',
      ].join(' ').toLowerCase();

      let score = rect.top;
      if (rect.top < window.innerHeight * 0.45) score -= 2_000;
      score -= Math.min(rect.width, 1_200);
      if (/标题|title|headline/.test(meta)) score -= 10_000;
      if (el instanceof HTMLTextAreaElement) score -= 500;
      if (el instanceof HTMLInputElement) score -= 300;
      return score;
    };

    const findInDocument = (doc: Document): HTMLElement | null => {
      const explicit = Array.from(doc.querySelectorAll(selector))
        .map((candidate) => candidate instanceof HTMLElement ? normalizeWritable(candidate) : null)
        .filter((candidate): candidate is HTMLElement => !!candidate && isVisible(candidate) && isWritable(candidate));
      if (explicit.length > 0) {
        return explicit.sort((a, b) => scoreTitleCandidate(a) - scoreTitleCandidate(b))[0] ?? null;
      }

      return null;
    };

    const poll = () => {
      let el = findInDocument(document);
      if (!el) {
        for (const frame of Array.from(document.querySelectorAll('iframe'))) {
          try {
            const doc = frame.contentDocument;
            if (!doc) continue;
            el = findInDocument(doc);
            if (el) break;
          } catch {
            // Ignore cross-origin iframes.
          }
        }
      }
      if (el) {
        const ownerDoc = el.ownerDocument;
        const ownerWin = ownerDoc.defaultView ?? window;
        const currentValue = readValue(el).replace(/\s+/g, ' ').trim();
        if (currentValue === normalizedTarget) {
          resolve(true);
          return;
        }
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
          const proto = el instanceof HTMLTextAreaElement
            ? HTMLTextAreaElement.prototype
            : HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
          if (setter) setter.call(el, text);
          else el.value = text;
          const tracker = (el as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
          if (tracker) tracker.setValue('');
          el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          resolve(true);
          return;
        }

        if ('value' in el && typeof (el as HTMLInputElement & { value?: unknown }).value === 'string') {
          try {
            (el as HTMLInputElement & { value: string }).value = text;
          } catch {
            // Fall through to text-based fill below if direct assignment is rejected.
          }
          el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
          el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          resolve(true);
          return;
        }

        el.focus();
        setTimeout(() => {
          const sel = ownerWin.getSelection();
          if (sel) {
            const range = ownerDoc.createRange();
            range.selectNodeContents(el);
            sel.removeAllRanges();
            sel.addRange(range);
          }
          ownerDoc.execCommand('delete', false);
          el.textContent = '';
          if (!ownerDoc.execCommand('insertText', false, text)) {
            el.textContent = text;
            el.dispatchEvent(new InputEvent('beforeinput', {
              bubbles: true,
              cancelable: true,
              inputType: 'insertText',
              data: text,
            }));
            el.dispatchEvent(new InputEvent('input', {
              bubbles: true,
              inputType: 'insertText',
              data: text,
            }));
          }
          resolve(true);
        }, 50);
        return;
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 100);
    };

    poll();
  });
}

function mainWorldFillArticleContentField(selector: string, text: string, waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    const normalizedTarget = text.replace(/\s+/g, ' ').trim();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      if (el instanceof HTMLBodyElement) {
        const ownerWin = el.ownerDocument.defaultView;
        const frameEl = ownerWin?.frameElement;
        if (frameEl instanceof HTMLElement) {
          const frameStyle = ownerWin?.parent?.getComputedStyle(frameEl) ?? window.getComputedStyle(frameEl);
          const frameRect = frameEl.getBoundingClientRect();
          return frameStyle.display !== 'none' && frameStyle.visibility !== 'hidden' && frameStyle.opacity !== '0' && frameRect.width > 0 && frameRect.height > 0;
        }
        return el.ownerDocument.documentElement.clientWidth > 0 && el.ownerDocument.documentElement.clientHeight > 0;
      }
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const isWritable = (el: HTMLElement): boolean => {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        return !el.disabled && !el.readOnly;
      }
      if ('value' in el && typeof (el as HTMLInputElement & { value?: unknown }).value === 'string') {
        const writableCandidate = el as HTMLElement & { disabled?: boolean; readOnly?: boolean };
        return !writableCandidate.disabled && !writableCandidate.readOnly;
      }
      return el.getAttribute('contenteditable') === 'true' || el.getAttribute('role') === 'textbox';
    };

    const normalizeWritable = (el: HTMLElement): HTMLElement | null => {
      if (el.matches('body[contenteditable="true"]')) return el;
      const fromClosest = el.closest('input, textarea, body[contenteditable="true"], [contenteditable="true"], [role="textbox"]') as HTMLElement | null;
      if (fromClosest) return fromClosest;
      const shadowRoot = el.shadowRoot ?? null;
      if (shadowRoot) {
        const shadowWritable = shadowRoot.querySelector('input, textarea, body[contenteditable="true"], [contenteditable="true"], [role="textbox"]');
        if (shadowWritable instanceof HTMLElement) return shadowWritable;
      }
      if ('value' in el && typeof (el as HTMLInputElement & { value?: unknown }).value === 'string') return el;
      return el;
    };

    const isTitleLike = (el: HTMLElement): boolean => {
      const meta = [
        el.getAttribute('placeholder') ?? '',
        el.getAttribute('data-placeholder') ?? '',
        el.getAttribute('aria-label') ?? '',
        el.getAttribute('title') ?? '',
        el.textContent ?? '',
      ].join(' ').toLowerCase();
      return /标题|title|headline|请输入标题|文章标题|请在这里输入标题|好的标题/.test(meta);
    };

    const readValue = (el: HTMLElement): string => {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        return el.value ?? '';
      }
      if ('value' in el && typeof (el as HTMLInputElement & { value?: unknown }).value === 'string') {
        return String((el as HTMLInputElement & { value: string }).value ?? '');
      }
      return el.textContent ?? '';
    };

    const scoreCandidate = (el: HTMLElement): number => {
      const rect = el.getBoundingClientRect();
      let score = 0;
      score -= Math.min(rect.width, 1400);
      score -= Math.min(rect.height * 4, 2400);
      score += Math.abs(rect.left + rect.width / 2 - window.innerWidth / 2);
      score += Math.max(0, 220 - rect.top);
      if (isTitleLike(el)) score += 10_000;
      if (el instanceof HTMLTextAreaElement) score -= 300;
      if (el.getAttribute('contenteditable') === 'true') score -= 500;
      return score;
    };

    const fillElement = (el: HTMLElement): void => {
      const ownerDoc = el.ownerDocument;
      const ownerWin = ownerDoc.defaultView ?? window;
      const currentValue = readValue(el).replace(/\s+/g, ' ').trim();
      if (currentValue === normalizedTarget) {
        resolve(true);
        return;
      }
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        const proto = el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, text);
        else el.value = text;
        const tracker = (el as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
        if (tracker) tracker.setValue('');
        el.dispatchEvent(new InputEvent('beforeinput', {
          bubbles: true,
          cancelable: true,
          inputType: 'insertText',
          data: text,
        }));
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        resolve(true);
        return;
      }

      if ('value' in el && typeof (el as HTMLInputElement & { value?: unknown }).value === 'string') {
        try {
          (el as HTMLInputElement & { value: string }).value = text;
        } catch {
          // Fall through to text-based fill below if direct assignment is rejected.
        }
        el.dispatchEvent(new InputEvent('beforeinput', {
          bubbles: true,
          cancelable: true,
          inputType: 'insertText',
          data: text,
        }));
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        resolve(true);
        return;
      }

      el.focus();
      setTimeout(() => {
        const sel = ownerWin.getSelection();
        if (sel) {
          const range = ownerDoc.createRange();
          range.selectNodeContents(el);
          sel.removeAllRanges();
          sel.addRange(range);
        }

        ownerDoc.execCommand('delete', false);
        el.textContent = '';
        if (!ownerDoc.execCommand('insertText', false, text)) {
          el.textContent = text;
          el.dispatchEvent(new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: 'insertText',
            data: text,
          }));
          el.dispatchEvent(new InputEvent('input', {
            bubbles: true,
            inputType: 'insertText',
            data: text,
          }));
        }
        resolve(true);
      }, 50);
    };

    const findInDocument = (doc: Document): HTMLElement | null => {
      const explicit = Array.from(doc.querySelectorAll(selector))
        .map((candidate) => candidate instanceof HTMLElement ? normalizeWritable(candidate) : null)
        .filter((candidate): candidate is HTMLElement => !!candidate && isVisible(candidate) && isWritable(candidate) && !isTitleLike(candidate));
      if (explicit.length > 0) {
        return explicit.sort((a, b) => scoreCandidate(a) - scoreCandidate(b))[0] ?? null;
      }

      const fallback = Array.from(
        doc.querySelectorAll('textarea, [contenteditable="true"], [role="textbox"]'),
      ).filter((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate) && isWritable(candidate) && !isTitleLike(candidate));

      if (fallback.length === 0) return null;
      return fallback.sort((a, b) => scoreCandidate(a) - scoreCandidate(b))[0] ?? null;
    };

    const poll = () => {
      let target = findInDocument(document);

      if (!target) {
        for (const frame of Array.from(document.querySelectorAll('iframe'))) {
          try {
            const doc = frame.contentDocument;
            if (!doc) continue;
            target = findInDocument(doc);
            if (target) break;
          } catch {
            // Ignore cross-origin iframes.
          }
        }
      }

      if (target) {
        fillElement(target);
        return;
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldPasteMarkdownField(
  selector: string,
  markdownText: string,
  htmlText: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    const normalizedTarget = markdownText.replace(/\s+/g, ' ').trim();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      if (el instanceof HTMLBodyElement) {
        const ownerWin = el.ownerDocument.defaultView;
        const frameEl = ownerWin?.frameElement;
        if (frameEl instanceof HTMLElement) {
          const frameStyle = ownerWin?.parent?.getComputedStyle(frameEl) ?? window.getComputedStyle(frameEl);
          const frameRect = frameEl.getBoundingClientRect();
          return frameStyle.display !== 'none' && frameStyle.visibility !== 'hidden' && frameStyle.opacity !== '0' && frameRect.width > 0 && frameRect.height > 0;
        }
        return el.ownerDocument.documentElement.clientWidth > 0 && el.ownerDocument.documentElement.clientHeight > 0;
      }
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const normalizeWritable = (el: HTMLElement): HTMLElement | null =>
      (el.closest('input, textarea, body[contenteditable="true"], [contenteditable="true"], [role="textbox"]') as HTMLElement | null) ?? el;

    const isWritable = (el: HTMLElement): boolean => {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        return !el.disabled && !el.readOnly;
      }
      return el.matches('body[contenteditable="true"], [contenteditable="true"], [role="textbox"]');
    };

    const findTargetInDocument = (doc: Document): HTMLElement | null => {
      const candidates = Array.from(doc.querySelectorAll(selector));
      const explicit = candidates.find((candidate): candidate is HTMLElement => {
        if (!(candidate instanceof HTMLElement)) return false;
        const normalized = normalizeWritable(candidate);
        if (!(normalized instanceof HTMLElement) || !isVisible(normalized)) return false;
        return isWritable(normalized);
      });
      if (!(explicit instanceof HTMLElement)) return null;
      return normalizeWritable(explicit);
    };

    const findTarget = (): HTMLElement | null => {
      let target = findTargetInDocument(document);
      if (target) return target;

      for (const frame of Array.from(document.querySelectorAll('iframe'))) {
        try {
          const doc = frame.contentDocument;
          if (!doc) continue;
          target = findTargetInDocument(doc);
          if (target) return target;
        } catch {
          // Ignore cross-origin iframes.
        }
      }

      return null;
    };

    const setSelectionToEnd = (el: HTMLElement) => {
      const ownerDoc = el.ownerDocument;
      const ownerWin = ownerDoc.defaultView ?? window;
      const sel = ownerWin.getSelection();
      if (!sel) return;
      const range = ownerDoc.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    };

    const fill = (el: HTMLElement) => {
      const ownerDoc = el.ownerDocument;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        const currentValue = (el.value ?? '').replace(/\s+/g, ' ').trim();
        if (currentValue === normalizedTarget) {
          resolve(true);
          return;
        }
        const proto = el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, markdownText);
        else el.value = markdownText;
        const tracker = (el as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
        if (tracker) tracker.setValue('');
        el.dispatchEvent(new InputEvent('beforeinput', {
          bubbles: true,
          cancelable: true,
          inputType: 'insertFromPaste',
          data: markdownText,
        }));
        el.dispatchEvent(new InputEvent('input', {
          bubbles: true,
          inputType: 'insertFromPaste',
          data: markdownText,
        }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        resolve(true);
        return;
      }

      el.focus();
      setTimeout(() => {
        const currentValue = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (currentValue === normalizedTarget) {
          resolve(true);
          return;
        }
        setSelectionToEnd(el);
        ownerDoc.execCommand('delete', false);
        el.textContent = '';
        const beforeText = el.textContent ?? '';
        const beforeHtml = el.innerHTML;

        try {
          const dt = new DataTransfer();
          dt.setData('text/plain', markdownText);
          dt.setData('text/markdown', markdownText);
          dt.setData('text/x-markdown', markdownText);
          if (htmlText) dt.setData('text/html', htmlText);

          el.dispatchEvent(new ClipboardEvent('paste', {
            bubbles: true,
            cancelable: true,
            clipboardData: dt,
          }));
          el.dispatchEvent(new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: 'insertFromPaste',
            data: markdownText,
          }));
        } catch {
          // Fall through to HTML insertion below.
        }

        setTimeout(() => {
          const changed = (el.textContent ?? '') !== beforeText || el.innerHTML !== beforeHtml;
          if (changed) {
            resolve(true);
            return;
          }

          setSelectionToEnd(el);
          if (htmlText && ownerDoc.execCommand('insertHTML', false, htmlText)) {
            el.dispatchEvent(new InputEvent('input', {
              bubbles: true,
              inputType: 'insertFromPaste',
              data: markdownText,
            }));
            resolve(true);
            return;
          }

          if (ownerDoc.execCommand('insertText', false, markdownText)) {
            el.dispatchEvent(new InputEvent('input', {
              bubbles: true,
              inputType: 'insertText',
              data: markdownText,
            }));
            resolve(true);
            return;
          }

          resolve(false);
        }, 80);
      }, 50);
    };

    const poll = () => {
      const el = findTarget();
      if (el) { fill(el); return; }
      if (Date.now() - start > waitMs) {
        console.warn(`[Meloo:MAIN] Timeout waiting for markdown target "${selector}"`);
        resolve(false);
        return;
      }
      setTimeout(poll, 100);
    };

    poll();
  });
}

function mainWorldFillBilibiliArticle(
  title: string | undefined,
  markdownText: string,
  htmlText: string,
  waitMs: number,
): Promise<MainWorldArticleFillResult> {
  return new Promise((resolve) => {
    const start = Date.now();
    const normalizedExpectedText = (() => {
      if (htmlText.trim()) {
        const probe = document.createElement('div');
        probe.innerHTML = htmlText;
        const plain = (probe.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (plain) return plain;
      }
      return markdownText.replace(/\s+/g, ' ').trim();
    })();
    const expectedProbe = normalizedExpectedText.slice(0, Math.min(12, normalizedExpectedText.length));
    const fallbackHtml =
      htmlText.trim() ||
      markdownText
        .split(/\n{2,}/)
        .map((chunk) => chunk.trim())
        .filter(Boolean)
        .map(
          (chunk) =>
            `<p>${chunk
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/\n/g, '<br>')}</p>`,
        )
        .join('');

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' && rect.width > 0 && rect.height > 0;
    };

    const createPasteEvent = (dt: DataTransfer): Event => {
      try {
        return new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        });
      } catch {
        const event = new Event('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'clipboardData', { value: dt });
        Object.defineProperty(event, 'dataTransfer', { value: dt });
        return event;
      }
    };

    const setTextLikeValue = (el: HTMLInputElement | HTMLTextAreaElement, value: string): boolean => {
      el.focus();
      el.select?.();
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, value);
      else el.value = value;
      const tracker = (el as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
      if (tracker) tracker.setValue('');
      el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: value }));
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
      el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
      el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new Event('blur', { bubbles: true }));
      return true;
    };

    const click = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window, button: 0 }));
      el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window, button: 0 }));
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, button: 0 }));
      el.click();
    };

    const pickActiveBody = (): HTMLElement | null => {
      const active = document.activeElement;
      if (active instanceof HTMLElement &&
          active.matches('div.tiptap.ProseMirror.eva3-editor[contenteditable="true"], div.tiptap.ProseMirror[contenteditable="true"], div[role="textbox"][contenteditable="true"]') &&
          isVisible(active)) {
        return active;
      }
      return null;
    };

    const readNormalizedText = (el: HTMLElement): string =>
      (el.textContent ?? '').replace(/\s+/g, ' ').trim();

    const resolveProseMirrorController = (root: HTMLElement): {
      editor?: {
        view?: unknown;
        commands?: Record<string, (...args: any[]) => unknown>;
        chain?: () => Record<string, (...args: any[]) => unknown>;
      };
      view?: {
        state?: {
          doc?: { content?: { size?: number } };
          tr?: {
            delete?: (from: number, to: number) => unknown;
            insert?: (pos: number, content: unknown) => unknown;
            insertText?: (text: string, from?: number, to?: number) => unknown;
            scrollIntoView?: () => unknown;
          };
        };
        dispatch?: (tr: unknown) => void;
        focus?: () => void;
        someProp?: (name: string, f: (value: unknown) => unknown) => unknown;
      };
    } | null => {
      const nodes: HTMLElement[] = [];
      let current: HTMLElement | null = root;
      for (let depth = 0; current && depth < 4; depth += 1) {
        nodes.push(current);
        current = current.parentElement;
      }
      nodes.push(...Array.from(root.querySelectorAll('*')).filter((candidate): candidate is HTMLElement => candidate instanceof HTMLElement));

      for (const candidate of nodes) {
        const directView = (candidate as HTMLElement & { pmViewDesc?: { view?: unknown } }).pmViewDesc?.view;
        if (directView && typeof (directView as { dispatch?: unknown }).dispatch === 'function') {
          return { view: directView as { dispatch?: (tr: unknown) => void; focus?: () => void; someProp?: (name: string, f: (value: unknown) => unknown) => unknown; state?: { doc?: { content?: { size?: number } }; tr?: { delete?: (from: number, to: number) => unknown; insert?: (pos: number, content: unknown) => unknown; insertText?: (text: string, from?: number, to?: number) => unknown; scrollIntoView?: () => unknown } } } };
        }

        const anyCandidate = candidate as HTMLElement & Record<string, unknown> & {
          __tiptapEditor?: unknown;
          editor?: unknown;
          __vueParentComponent?: {
            ctx?: Record<string, unknown>;
            proxy?: Record<string, unknown>;
            setupState?: Record<string, unknown>;
            exposed?: Record<string, unknown>;
          };
        };
        const maybeEditors = [
          anyCandidate.__tiptapEditor,
          anyCandidate.editor,
          anyCandidate.__vueParentComponent?.ctx?.editor,
          anyCandidate.__vueParentComponent?.proxy?.editor,
          anyCandidate.__vueParentComponent?.setupState?.editor,
          anyCandidate.__vueParentComponent?.exposed?.editor,
          anyCandidate.__vueParentComponent?.ctx?.$,
        ];
        for (const maybeEditor of maybeEditors) {
          if (!maybeEditor || typeof maybeEditor !== 'object') continue;
          const editor = maybeEditor as {
            view?: unknown;
            commands?: Record<string, (...args: any[]) => unknown>;
            chain?: () => Record<string, (...args: any[]) => unknown>;
          };
          if (
            typeof editor.commands?.setContent === 'function' ||
            typeof editor.commands?.insertContent === 'function' ||
            typeof editor.chain === 'function' ||
            (editor.view && typeof (editor.view as { dispatch?: unknown }).dispatch === 'function')
          ) {
            return {
              editor,
              view: (editor.view && typeof (editor.view as { dispatch?: unknown }).dispatch === 'function'
                ? editor.view
                : undefined) as {
                dispatch?: (tr: unknown) => void;
                focus?: () => void;
                someProp?: (name: string, f: (value: unknown) => unknown) => unknown;
                state?: {
                  doc?: { content?: { size?: number } };
                  tr?: {
                    delete?: (from: number, to: number) => unknown;
                    insert?: (pos: number, content: unknown) => unknown;
                    insertText?: (text: string, from?: number, to?: number) => unknown;
                    scrollIntoView?: () => unknown;
                  };
                };
              } | undefined,
            };
          }
        }
      }

      return null;
    };

    const replaceViaProseMirrorController = (el: HTMLElement): boolean => {
      const controller = resolveProseMirrorController(el);
      if (!controller) return false;
      const editorPayload = fallbackHtml || `<p>${markdownText.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`;

      const editor = controller.editor;
      if (editor) {
        try {
          editor.commands?.focus?.();
          editor.commands?.clearContent?.(true);
          if (typeof editor.commands?.setContent === 'function') {
            editor.commands.setContent(editorPayload, false);
            return true;
          }
          if (typeof editor.commands?.insertContent === 'function') {
            editor.commands.insertContent(editorPayload);
            return true;
          }
          if (typeof editor.chain === 'function') {
            const chain = editor.chain();
            if (typeof chain.focus === 'function') chain.focus();
            if (typeof chain.clearContent === 'function') chain.clearContent(true);
            if (typeof chain.setContent === 'function') {
              const chained = chain.setContent(editorPayload, false);
              if (typeof chained?.run === 'function') chained.run();
              return true;
            }
            if (typeof chain.insertContent === 'function') {
              const chained = chain.insertContent(editorPayload);
              if (typeof chained?.run === 'function') chained.run();
              return true;
            }
          }
        } catch {
          // Fall through to view-level insertion.
        }
      }

      const view = controller.view;
      if (!view?.dispatch || !view.state?.tr) return false;

      try {
        let parser: {
          parseSlice?: (dom: Node, options?: Record<string, unknown>) => { content?: unknown };
          parse?: (dom: Node, options?: Record<string, unknown>) => { content?: unknown };
        } | null = null;
        if (typeof view.someProp === 'function') {
          view.someProp('clipboardParser', (value) => {
            parser = value as typeof parser;
            return value;
          });
          if (!parser) {
            view.someProp('domParser', (value) => {
              parser = value as typeof parser;
              return value;
            });
          }
        }

        const docSize = Number(view.state.doc?.content?.size ?? 0);
        const tr = view.state.tr;
        tr.delete?.(0, docSize);

        const wrapper = el.ownerDocument.createElement('div');
        wrapper.innerHTML = editorPayload;
        const parsedSlice = parser?.parseSlice?.(wrapper, { preserveWhitespace: true });
        const parsedDoc = !parsedSlice ? parser?.parse?.(wrapper, { preserveWhitespace: true }) : null;
        const parsedContent = parsedSlice?.content ?? parsedDoc?.content;

        if (parsedContent && typeof tr.insert === 'function') {
          tr.insert(0, parsedContent);
        } else if (typeof tr.insertText === 'function') {
          tr.insertText(markdownText, 0, 0);
        } else {
          return false;
        }

        view.dispatch(typeof tr.scrollIntoView === 'function' ? tr.scrollIntoView() : tr);
        view.focus?.();
        return true;
      } catch {
        return false;
      }
    };

    const fillRich = async (el: HTMLElement): Promise<boolean> => {
      const ownerDoc = el.ownerDocument;
      const ownerWin = ownerDoc.defaultView ?? window;
      click(el);
      el.focus();
      if (replaceViaProseMirrorController(el)) {
        await new Promise((resolve) => setTimeout(resolve, 420));
        const actualText = readNormalizedText(el);
        if (actualText.length > 0 && (expectedProbe.length === 0 || actualText.includes(expectedProbe))) {
          return true;
        }
      }

      const sel = ownerWin.getSelection();
      if (sel) {
        const range = ownerDoc.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      ownerDoc.execCommand('delete', false);
      el.innerHTML = '<p data-placeholder="请输入正文"><br class="ProseMirror-trailingBreak"></p>';

      if (sel) {
        const range = ownerDoc.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      }

      try {
        const dt = new DataTransfer();
        dt.setData('text/plain', markdownText);
        dt.setData('text/markdown', markdownText);
        dt.setData('text/x-markdown', markdownText);
        if (htmlText.trim()) dt.setData('text/html', htmlText);
        const pasteEvent = createPasteEvent(dt);
        el.dispatchEvent(pasteEvent);
        const active = pickActiveBody();
        if (active && active !== el) active.dispatchEvent(createPasteEvent(dt));
      } catch {
        // Fall through to execCommand insertion.
      }

      await new Promise((resolve) => setTimeout(resolve, 360));
      let actualText = readNormalizedText(el);
      if (actualText.length > 0 && (expectedProbe.length === 0 || actualText.includes(expectedProbe))) {
        return true;
      }

      if (fallbackHtml && ownerDoc.execCommand('insertHTML', false, fallbackHtml)) {
        el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertFromPaste', data: markdownText }));
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: markdownText }));
        await new Promise((resolve) => setTimeout(resolve, 30));
        actualText = readNormalizedText(el);
        if (actualText.length > 0 && (expectedProbe.length === 0 || actualText.includes(expectedProbe))) {
          return true;
        }
      }

      if (!ownerDoc.execCommand('insertText', false, markdownText)) {
        el.textContent = markdownText;
      }
      el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: markdownText }));
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: markdownText }));
      actualText = readNormalizedText(el);
      return actualText.length > 0 && (expectedProbe.length === 0 || actualText.includes(expectedProbe));
    };

    const findTitleInput = (): HTMLTextAreaElement | HTMLInputElement | null => {
      const exact = document.querySelector('textarea.title-input__inner');
      if (exact instanceof HTMLTextAreaElement) return exact;
      const fallback = document.querySelector('textarea[placeholder*="请输入标题"], input.title-input__inner, input[placeholder*="请输入标题"]');
      return (fallback instanceof HTMLTextAreaElement || fallback instanceof HTMLInputElement) ? fallback : null;
    };

    const findBodyEditor = (): HTMLElement | null => {
      const exact = document.querySelector('div.tiptap.ProseMirror.eva3-editor');
      if (exact instanceof HTMLElement) return exact;
      const fallback = document.querySelector('div.tiptap.ProseMirror, div[role="textbox"][contenteditable="true"]');
      return fallback instanceof HTMLElement ? fallback : null;
    };

    const poll = () => {
      const titleEl = findTitleInput();
      let richTarget = findBodyEditor();

      if (richTarget) {
        click(richTarget);
        richTarget = pickActiveBody() ?? richTarget;
      }

      if ((!title || titleEl) && richTarget) {
        void (async () => {
          const titleOk = !title || (!!titleEl && (() => {
            setTextLikeValue(titleEl, title);
            return true;
          })());
          const bodyOk = await fillRich(richTarget);
          resolve({ titleFilled: titleOk, bodyFilled: bodyOk });
        })();
        return;
      }

      if (Date.now() - start > waitMs) {
        resolve({ titleFilled: !title?.trim(), bodyFilled: false });
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldFillBaijiahaoArticle(
  title: string | undefined,
  markdownText: string,
  htmlText: string,
  waitMs: number,
): Promise<MainWorldArticleFillResult> {
  return new Promise((resolve) => {
    const start = Date.now();
    const normalizedBody = (() => {
      if (htmlText.trim()) {
        const probe = document.createElement('div');
        probe.innerHTML = htmlText;
        return (probe.textContent ?? '').replace(/\s+/g, ' ').trim();
      }
      return markdownText.replace(/\s+/g, ' ').trim();
    })();
    const bodyProbe = normalizedBody.slice(0, Math.min(12, normalizedBody.length));
    const fallbackHtml =
      htmlText.trim() ||
      markdownText
        .split(/\n{2,}/)
        .map((chunk) => chunk.trim())
        .filter(Boolean)
        .map(
          (chunk) =>
            `<p>${chunk
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/\n/g, '<br>')}</p>`,
        )
        .join('');

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      if (el instanceof HTMLBodyElement) {
        const ownerWin = el.ownerDocument.defaultView;
        const frameEl = ownerWin?.frameElement;
        if (frameEl instanceof HTMLElement) {
          const style = (ownerWin?.parent ?? window).getComputedStyle(frameEl);
          const rect = frameEl.getBoundingClientRect();
          return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' && rect.width > 0 && rect.height > 0;
        }
      }
      const style = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' && rect.width > 0 && rect.height > 0;
    };

    const normalizeText = (value: string): string =>
      value.replace(/\s+/g, ' ').trim();

    const createPasteEvent = (dt: DataTransfer): Event => {
      try {
        return new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        });
      } catch {
        const event = new Event('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'clipboardData', { value: dt });
        Object.defineProperty(event, 'dataTransfer', { value: dt });
        return event;
      }
    };

    const click = (el: HTMLElement): void => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      const rect = el.getBoundingClientRect();
      const x = rect.left + Math.min(Math.max(rect.width * 0.15, 18), Math.max(rect.width - 18, 18));
      const y = rect.top + Math.min(Math.max(rect.height * 0.45, 18), Math.max(rect.height - 18, 18));
      const shared = { bubbles: true, cancelable: true, view: el.ownerDocument.defaultView ?? window, clientX: x, clientY: y, screenX: x, screenY: y };
      el.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      el.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      el.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      el.click();
    };

    const setSelection = (el: HTMLElement, mode: 'all' | 'end' = 'all'): void => {
      const ownerDoc = el.ownerDocument;
      const ownerWin = ownerDoc.defaultView ?? window;
      const selection = ownerWin.getSelection();
      if (!selection) return;
      const leaf = (el.querySelector('p, div, span') as HTMLElement | null) ?? el;
      const targetNode = leaf.firstChild && leaf.firstChild.nodeType === Node.TEXT_NODE ? leaf.firstChild : leaf;
      const range = ownerDoc.createRange();
      if (targetNode instanceof Text) {
        range.setStart(targetNode, mode === 'end' ? targetNode.textContent?.length ?? 0 : 0);
        range.setEnd(targetNode, mode === 'end' ? targetNode.textContent?.length ?? 0 : targetNode.textContent?.length ?? 0);
      } else {
        range.selectNodeContents(targetNode);
        if (mode === 'end') range.collapse(false);
      }
      selection.removeAllRanges();
      selection.addRange(range);
    };

    const fillTitle = async (el: HTMLElement, value: string): Promise<boolean> => {
      const ownerDoc = el.ownerDocument;
      const ownerWin = ownerDoc.defaultView ?? window;
      click(el);
      ownerWin.focus();
      el.focus();
      setSelection(el, 'all');
      try {
        const dt = new DataTransfer();
        dt.setData('text/plain', value);
        const pasteEvent = createPasteEvent(dt);
        el.dispatchEvent(pasteEvent);
        if (ownerDoc.activeElement instanceof HTMLElement && ownerDoc.activeElement !== el) {
          ownerDoc.activeElement.dispatchEvent(createPasteEvent(dt));
        }
      } catch {
        // Fall through to execCommand insertion.
      }
      await new Promise((resolve) => setTimeout(resolve, 180));
      let actual = normalizeText(el.textContent ?? '');
      const expected = normalizeText(value);
      const probe = expected.slice(0, Math.min(8, expected.length));
      if (actual === expected || (probe.length > 0 && actual.includes(probe))) {
        return true;
      }

      setSelection(el, 'all');
      if (!ownerDoc.execCommand('delete', false)) el.textContent = '';
      setSelection(el, 'end');
      if (!ownerDoc.execCommand('insertText', false, value)) el.textContent = value;
      el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: value }));
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
      el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
      await new Promise((resolve) => setTimeout(resolve, 160));
      actual = normalizeText(el.textContent ?? '');
      if (actual === expected || (probe.length > 0 && actual.includes(probe))) {
        return true;
      }

      el.innerHTML = `<p dir="auto">${value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`;
      el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: value }));
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
      el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
      await new Promise((resolve) => setTimeout(resolve, 220));
      actual = normalizeText(el.textContent ?? '');
      return actual === expected || (probe.length > 0 && actual.includes(probe)) || normalizeText(ownerDoc.activeElement instanceof HTMLElement ? ownerDoc.activeElement.textContent ?? '' : '').includes(probe);
    };

    const fillBody = async (el: HTMLElement): Promise<boolean> => {
      const ownerDoc = el.ownerDocument;
      const ownerWin = ownerDoc.defaultView ?? window;
      const root = el instanceof HTMLBodyElement
        ? el
        : (ownerDoc.body instanceof HTMLElement && ownerDoc.body.getAttribute('contenteditable') === 'true'
          ? ownerDoc.body
          : el);

      ownerWin.focus();
      click(root);
      root.focus();
      setSelection(root, 'all');
      try {
        ownerDoc.execCommand('delete', false);
      } catch {
        root.innerHTML = '';
      }
      setSelection(root, 'end');

      try {
        const dt = new DataTransfer();
        dt.setData('text/plain', markdownText);
        dt.setData('text/markdown', markdownText);
        dt.setData('text/x-markdown', markdownText);
        if (htmlText.trim()) dt.setData('text/html', htmlText);
        const pasteEvent = createPasteEvent(dt);
        root.dispatchEvent(pasteEvent);
        if (ownerDoc.activeElement instanceof HTMLElement && ownerDoc.activeElement !== root) {
          ownerDoc.activeElement.dispatchEvent(createPasteEvent(dt));
        }
        root.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertFromPaste', data: markdownText }));
      } catch {
        // Fall through.
      }

      await new Promise((resolve) => setTimeout(resolve, 80));
      let actual = normalizeText(root.textContent ?? '');
      if (actual.length > 0 && (bodyProbe.length === 0 || actual.includes(bodyProbe))) {
        return true;
      }

      if (fallbackHtml && ownerDoc.execCommand('insertHTML', false, fallbackHtml)) {
        root.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertFromPaste', data: markdownText }));
        root.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: markdownText }));
        await new Promise((resolve) => setTimeout(resolve, 30));
        actual = normalizeText(root.textContent ?? '');
        if (actual.length > 0 && (bodyProbe.length === 0 || actual.includes(bodyProbe))) {
          return true;
        }
      }

      if (ownerDoc.execCommand('insertText', false, markdownText)) {
        root.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: markdownText }));
        root.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: markdownText }));
        await new Promise((resolve) => setTimeout(resolve, 30));
        actual = normalizeText(root.textContent ?? '');
        if (actual.length > 0 && (bodyProbe.length === 0 || actual.includes(bodyProbe))) {
          return true;
        }
      }

      root.innerHTML = fallbackHtml;
      root.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertFromPaste', data: markdownText }));
      root.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: markdownText }));
      await new Promise((resolve) => setTimeout(resolve, 50));
      actual = normalizeText(root.textContent ?? '');
      return actual.length > 0 && (bodyProbe.length === 0 || actual.includes(bodyProbe));
    };

    const findBodyTargetInDocument = (doc: Document): HTMLElement | null => {
      const directBody = Array.from(doc.querySelectorAll('body.view.news-editor-pc[contenteditable="true"], body[contenteditable="true"]'))
        .find((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate)) ?? null;
      if (directBody) return directBody;

      const diagnoseParagraph = Array.from(doc.querySelectorAll('p[data-diagnose-id]'))
        .find((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate)) ?? null;
      if (!diagnoseParagraph) return null;

      const ownerBody = diagnoseParagraph.ownerDocument.body;
      if (ownerBody instanceof HTMLElement && ownerBody.getAttribute('contenteditable') === 'true' && isVisible(ownerBody)) {
        return ownerBody;
      }

      return diagnoseParagraph;
    };

    const poll = () => {
      const titleTarget = Array.from(document.querySelectorAll('div[data-lexical-editor="true"][contenteditable="true"], div[class*="editor"][data-lexical-editor="true"][contenteditable="true"]'))
        .filter((candidate): candidate is HTMLElement =>
          candidate instanceof HTMLElement &&
          ((candidate.offsetParent !== null) || isVisible(candidate)))
        .sort((left, right) => {
          const leftRect = left.getBoundingClientRect();
          const rightRect = right.getBoundingClientRect();
          return leftRect.top - rightRect.top || leftRect.left - rightRect.left;
        })[0] ?? null;
      const bodyTarget = findBodyTargetInDocument(document) ?? Array.from(document.querySelectorAll('iframe'))
        .filter((frame): frame is HTMLIFrameElement => frame instanceof HTMLIFrameElement)
        .map((frame) => {
          try {
            const doc = frame.contentDocument;
            if (!doc) return null;
            return findBodyTargetInDocument(doc);
          } catch {
            return null;
          }
        })
        .find((candidate): candidate is HTMLElement => !!candidate) ?? null;

      if ((!title || titleTarget) && bodyTarget) {
        void (async () => {
          const titleOk = !title || (titleTarget ? await fillTitle(titleTarget, title) : false);
          const bodyOk = await fillBody(bodyTarget);
          resolve({ titleFilled: titleOk, bodyFilled: bodyOk });
        })();
        return;
      }

      if (Date.now() - start > waitMs) {
        resolve({ titleFilled: !title?.trim(), bodyFilled: false });
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldFillWordpressArticle(
  title: string | undefined,
  markdownText: string,
  htmlText: string,
  waitMs: number,
): Promise<MainWorldArticleFillResult> {
  return new Promise((resolve) => {
    const start = Date.now();
    const apiWaitUntil = start + Math.min(Math.max(Math.floor(waitMs * 0.5), 1_500), 4_500);
    const normalizedBody = (() => {
      if (htmlText.trim()) {
        const probe = document.createElement('div');
        probe.innerHTML = htmlText;
        return (probe.textContent ?? '').replace(/\s+/g, ' ').trim();
      }
      return markdownText.replace(/\s+/g, ' ').trim();
    })();
    const bodyProbe = normalizedBody.slice(0, Math.min(12, normalizedBody.length));

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' && rect.width > 0 && rect.height > 0;
    };

    const stripHtml = (value: string): string =>
      value.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

    const resolveEditorDocuments = (): Document[] => {
      const docs: Document[] = [document];
      const frames = Array.from(document.querySelectorAll('iframe[name="editor-canvas"], iframe[title*="Editor canvas"], iframe'));
      for (const frame of frames) {
        if (!(frame instanceof HTMLIFrameElement)) continue;
        try {
          const doc = frame.contentDocument;
          if (doc) docs.push(doc);
        } catch {
          // Ignore inaccessible frames.
        }
      }
      return docs;
    };

    const hasWordpressApi = (): boolean => {
      const wpApi = (window as typeof window & {
        wp?: {
          data?: {
            dispatch?: (storeName: string) => Record<string, (...args: any[]) => unknown>;
            select?: (storeName: string) => Record<string, (...args: any[]) => unknown>;
          };
          blocks?: {
            parse?: (html: string) => any[];
            createBlock?: (name: string, attributes?: Record<string, unknown>) => any;
          };
        };
      }).wp;
      return Boolean(wpApi?.data?.dispatch && wpApi.data.select && wpApi.blocks?.createBlock);
    };

    const fillWithWordpressApi = (): MainWorldArticleFillResult | null => {
      const wpApi = (window as typeof window & {
        wp?: {
          data?: {
            dispatch?: (storeName: string) => Record<string, (...args: any[]) => unknown>;
            select?: (storeName: string) => Record<string, (...args: any[]) => unknown>;
          };
          blocks?: {
            parse?: (html: string) => any[];
            createBlock?: (name: string, attributes?: Record<string, unknown>) => any;
          };
        };
      }).wp;

      if (!wpApi?.data?.dispatch || !wpApi.data.select || !wpApi.blocks) {
        return null;
      }

      try {
        const editorDispatch = wpApi.data.dispatch('core/editor');
        const editorSelect = wpApi.data.select('core/editor');
        const blockDispatch = wpApi.data.dispatch('core/block-editor');
        const blockSelect = wpApi.data.select('core/block-editor');
        const createBlock = wpApi.blocks.createBlock;

        if (!blockDispatch || !blockSelect || typeof createBlock !== 'function') {
          return { titleFilled: !title?.trim(), bodyFilled: false };
        }

        if (title && typeof editorDispatch.editPost === 'function') {
          editorDispatch.editPost({ title });
        }

        const parsedBlocks =
          htmlText.trim() && typeof wpApi.blocks.parse === 'function'
            ? wpApi.blocks.parse(htmlText).filter(Boolean)
            : [];

        const fallbackBlocks = markdownText
          .split(/\n{2,}/)
          .map((chunk) => chunk.trim())
          .filter(Boolean)
          .map((chunk) =>
            createBlock('core/paragraph', {
              content: chunk
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/\n/g, '<br>'),
            }),
          );

        const nextBlocks = parsedBlocks.length > 0 ? parsedBlocks : fallbackBlocks;
        if (nextBlocks.length === 0) {
          return { titleFilled: !title?.trim(), bodyFilled: false };
        }

        const existingBlocks = Array.isArray(blockSelect.getBlocks?.()) ? blockSelect.getBlocks() : [];
        const existingIds = existingBlocks
          .map((block: { clientId?: string }) => block?.clientId)
          .filter((clientId: string | undefined): clientId is string => Boolean(clientId));

        if (existingIds.length > 0 && typeof blockDispatch.replaceBlocks === 'function') {
          blockDispatch.replaceBlocks(existingIds, nextBlocks);
        } else if (typeof blockDispatch.resetBlocks === 'function') {
          blockDispatch.resetBlocks(nextBlocks);
        } else if (typeof blockDispatch.insertBlocks === 'function') {
          blockDispatch.insertBlocks(nextBlocks, 0);
        } else {
          return { titleFilled: !title?.trim(), bodyFilled: false };
        }

        const storedTitle = String(editorSelect.getEditedPostAttribute?.('title') ?? '').trim();
        const insertedBlocks = Array.isArray(blockSelect.getBlocks?.()) ? blockSelect.getBlocks() : [];
        const combinedBody = insertedBlocks
          .map((block: {
          attributes?: { content?: string };
          originalContent?: string;
          innerBlocks?: Array<{ attributes?: { content?: string }; originalContent?: string }>;
        }) => {
            const nestedContent = Array.isArray(block?.innerBlocks)
              ? block.innerBlocks
                  .map((child) => [child?.attributes?.content ?? '', child?.originalContent ?? ''].join(' ').trim())
                  .join(' ')
              : '';
            const content = [
            block?.attributes?.content ?? '',
            block?.originalContent ?? '',
              nestedContent,
            ]
              .join(' ')
              .trim();
            return stripHtml(content);
          })
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();

        const titleOk = !title || storedTitle.includes(title.slice(0, Math.min(8, title.length)));
        const bodyOk = combinedBody.length > 0 && (bodyProbe.length === 0 || combinedBody.includes(bodyProbe));
        return { titleFilled: titleOk, bodyFilled: bodyOk };
      } catch {
        return { titleFilled: !title?.trim(), bodyFilled: false };
      }
    };

    const fillBlock = (el: HTMLElement, value: string, preferHtml = false): boolean => {
      const ownerDoc = el.ownerDocument;
      const ownerWin = ownerDoc.defaultView ?? window;
      el.focus();
      const sel = ownerWin.getSelection();
      if (sel) {
        const range = ownerDoc.createRange();
        range.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      if (!ownerDoc.execCommand('delete', false)) el.textContent = '';
      let inserted = false;
      if (preferHtml && htmlText.trim()) {
        try {
          const dt = new DataTransfer();
          dt.setData('text/plain', markdownText);
          dt.setData('text/html', htmlText);
          el.dispatchEvent(new ClipboardEvent('paste', {
            bubbles: true,
            cancelable: true,
            clipboardData: dt,
          }));
          inserted = (el.textContent ?? '').replace(/\s+/g, ' ').trim().length > 0;
        } catch {
          // Fall through to execCommand insertion below.
        }

        if (!inserted && ownerDoc.execCommand('insertHTML', false, htmlText)) {
          inserted = (el.textContent ?? '').replace(/\s+/g, ' ').trim().length > 0;
        }
      }

      if (!inserted && !ownerDoc.execCommand('insertText', false, value)) el.textContent = value;
      el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: preferHtml ? 'insertFromPaste' : 'insertText', data: value }));
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: preferHtml ? 'insertFromPaste' : 'insertText', data: value }));
      return (el.textContent ?? '').replace(/\s+/g, ' ').trim().length > 0;
    };

    const poll = () => {
      const editorDocs = resolveEditorDocuments();
      const titleTarget = editorDocs
        .map((doc) =>
          Array.from(doc.querySelectorAll('h1.editor-post-title__input[contenteditable="true"], h1[aria-label="Add title"][contenteditable="true"], h1[contenteditable="true"]'))
            .find((candidate): candidate is HTMLElement =>
              candidate instanceof HTMLElement &&
              ((candidate.offsetParent !== null) || isVisible(candidate))) ?? null)
        .find((candidate): candidate is HTMLElement => !!candidate) ?? null;
      const bodyTarget = editorDocs
        .map((doc) =>
          Array.from(doc.querySelectorAll('p.block-editor-rich-text__editable[contenteditable="true"], p[role="document"][contenteditable="true"], .block-editor-rich-text__editable[contenteditable="true"]'))
            .find((candidate): candidate is HTMLElement =>
              candidate instanceof HTMLElement &&
              ((candidate.offsetParent !== null) || isVisible(candidate))) ?? null)
        .find((candidate): candidate is HTMLElement => !!candidate) ?? null;
      const apiReady = hasWordpressApi();

      if (apiReady) {
        const apiResult = fillWithWordpressApi();
        if (apiResult && ((!title || apiResult.titleFilled) && apiResult.bodyFilled)) {
          resolve(apiResult);
          return;
        }
        if (!titleTarget && !bodyTarget && Date.now() < apiWaitUntil) {
          setTimeout(poll, 120);
          return;
        }
      }

      if ((!title || titleTarget) && bodyTarget) {
        if (!apiReady && Date.now() < apiWaitUntil) {
          setTimeout(poll, 120);
          return;
        }

        const titleOk = !title || (titleTarget ? fillBlock(titleTarget, title) : false);
        const bodyOk = fillBlock(bodyTarget, markdownText, true);
        resolve({ titleFilled: titleOk, bodyFilled: bodyOk });
        return;
      }
      if (Date.now() - start > waitMs) {
        resolve({ titleFilled: !title?.trim(), bodyFilled: false });
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldFillCsdnArticle(
  title: string | undefined,
  markdownText: string,
  htmlText: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      if (el instanceof HTMLBodyElement) {
        const ownerWin = el.ownerDocument.defaultView;
        const frameEl = ownerWin?.frameElement;
        if (frameEl instanceof HTMLElement) {
          const style = window.getComputedStyle(frameEl);
          const rect = frameEl.getBoundingClientRect();
          return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' && rect.width > 0 && rect.height > 0;
        }
      }
      const style = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' && rect.width > 0 && rect.height > 0;
    };

    const buildFallbackHtml = (): string => {
      if (htmlText && htmlText.trim().length > 0) return htmlText;
      return markdownText
        .split(/\n{2,}/)
        .map((chunk) => `<p>${chunk.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`)
        .join('');
    };

    const resolveBodyFromFrame = (frame: HTMLIFrameElement): HTMLBodyElement | null => {
      try {
        const doc = frame.contentDocument;
        if (!doc) return null;
        const explicit = doc.querySelector('body.htmledit_views[contenteditable="true"], body.cke_editable[contenteditable="true"], body[contenteditable="true"]');
        if (explicit instanceof HTMLBodyElement && isVisible(explicit)) return explicit;
        if (doc.body instanceof HTMLBodyElement && doc.body.getAttribute('contenteditable') === 'true' && isVisible(doc.body)) {
          return doc.body;
        }
      } catch {
        // Ignore cross-origin iframes.
      }
      return null;
    };

    const setTitle = (el: HTMLInputElement | HTMLTextAreaElement, value: string): boolean => {
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, value);
        else el.value = value;
        const tracker = (el as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
        if (tracker) tracker.setValue('');
        el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: value }));
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return (el.value ?? '').replace(/\s+/g, ' ').trim() === value.replace(/\s+/g, ' ').trim();
    };

    const fillLegacyBody = (el: HTMLBodyElement): boolean => {
        const ownerDoc = el.ownerDocument;
        const ownerWin = ownerDoc.defaultView ?? window;
        ownerWin.focus();
        el.focus();
        const selection = ownerWin.getSelection();
        if (selection) {
          const range = ownerDoc.createRange();
          range.selectNodeContents(el);
          selection.removeAllRanges();
          selection.addRange(range);
        }
        el.innerHTML = buildFallbackHtml() || '<p><br></p>';
        el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertFromPaste', data: markdownText }));
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: markdownText }));
        return (el.textContent ?? '').replace(/\s+/g, ' ').trim().length > 0;
    };

    const fillMarkdownBody = (el: HTMLElement): boolean => {
        const ownerDoc = el.ownerDocument;
        const ownerWin = ownerDoc.defaultView ?? window;
        ownerWin.focus();
        el.focus();
        const selection = ownerWin.getSelection();
        if (selection) {
          const range = ownerDoc.createRange();
          range.selectNodeContents(el);
          selection.removeAllRanges();
          selection.addRange(range);
        }
        el.textContent = markdownText;
        el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: markdownText }));
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: markdownText }));
        return (el.textContent ?? '').replace(/\s+/g, ' ').trim() === markdownText.replace(/\s+/g, ' ').trim();
    };

    const poll = () => {
      const markdownTitle = document.querySelector('input.article-bar__title') as HTMLInputElement | null;
      const markdownBody = Array.from(document.querySelectorAll('pre.editor__inner[contenteditable="true"], pre.markdown-highlighting[contenteditable="true"]'))
        .find((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate)) ?? null;
      if ((!title || (markdownTitle && isVisible(markdownTitle))) && markdownBody) {
        const titleOk = !title || (markdownTitle ? setTitle(markdownTitle, title) : false);
        const bodyOk = fillMarkdownBody(markdownBody);
        resolve(titleOk && bodyOk);
        return;
      }

      const legacyTitle = document.querySelector('textarea#txtTitle, textarea.el_mcm-textarea__inner') as HTMLTextAreaElement | null;
      const activeFrame = document.activeElement instanceof HTMLIFrameElement ? document.activeElement : null;
      const legacyBody = (activeFrame ? resolveBodyFromFrame(activeFrame) : null)
        ?? Array.from(document.querySelectorAll('iframe'))
          .filter((frame): frame is HTMLIFrameElement => frame instanceof HTMLIFrameElement)
          .map((frame) => resolveBodyFromFrame(frame))
          .find((body): body is HTMLBodyElement => !!body)
        ?? null;

      if ((!title || (legacyTitle && isVisible(legacyTitle))) && legacyBody && isVisible(legacyBody)) {
        const titleOk = !title || (legacyTitle ? setTitle(legacyTitle, title) : false);
        const bodyOk = fillLegacyBody(legacyBody);
        resolve(titleOk && bodyOk);
        return;
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldFillModernArticle(
  titleSelector: string,
  bodySelector: string,
  title: string | undefined,
  markdownText: string,
  htmlText: string,
  waitMs: number,
  preferRichBody = false,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    const normalizedBody = markdownText.replace(/\s+/g, ' ').trim();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      if (el instanceof HTMLBodyElement) {
        const ownerWin = el.ownerDocument.defaultView;
        const frameEl = ownerWin?.frameElement;
        if (frameEl instanceof HTMLElement) {
          const style = (ownerWin?.parent ?? window).getComputedStyle(frameEl);
          const rect = frameEl.getBoundingClientRect();
          return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' && rect.width > 0 && rect.height > 0;
        }
      }
      const style = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' && rect.width > 0 && rect.height > 0;
    };

    const titleLikePattern = /标题|title|headline|文章标题|请输入标题|add title/i;
    const authorLikePattern = /作者|author/i;
    const bodyLikePattern = /正文|内容|story|body|从这里开始写正文|请输入正文|tell your story/i;

    const metaText = (el: HTMLElement): string => [
      el.innerText ?? '',
      el.getAttribute('placeholder') ?? '',
      el.getAttribute('data-placeholder') ?? '',
      el.getAttribute('aria-label') ?? '',
      el.getAttribute('title') ?? '',
    ].join(' ').toLowerCase();

    const isWritable = (el: HTMLElement): boolean => {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return !el.disabled && !el.readOnly;
      if ('value' in el && typeof (el as HTMLInputElement & { value?: unknown }).value === 'string') {
        const writableCandidate = el as HTMLElement & { disabled?: boolean; readOnly?: boolean };
        return !writableCandidate.disabled && !writableCandidate.readOnly;
      }
      return el.getAttribute('contenteditable') === 'true' ||
        el.getAttribute('role') === 'textbox' ||
        el.getAttribute('role') === 'document' ||
        el.getAttribute('data-slate-editor') === 'true' ||
        /\bprosemirror\b/i.test(el.className);
    };

    const resolveNearestWritable = (el: HTMLElement | null): HTMLElement | null => {
      if (!(el instanceof HTMLElement)) return null;
      if (isWritable(el)) return el;
      const ancestor = el.closest('input, textarea, body[contenteditable="true"], [contenteditable="true"], [role="textbox"], [role="document"], [data-slate-editor="true"], .ProseMirror') as HTMLElement | null;
      if (ancestor) return ancestor;
      const descendant = el.querySelector('input, textarea, body[contenteditable="true"], [contenteditable="true"], [role="textbox"], [role="document"], [data-slate-editor="true"], .ProseMirror');
      if (descendant instanceof HTMLElement) return descendant;
      const shadowRoot = el.shadowRoot ?? null;
      if (shadowRoot) {
        const shadowWritable = shadowRoot.querySelector('input, textarea, body[contenteditable="true"], [contenteditable="true"], [role="textbox"], [role="document"], [data-slate-editor="true"], .ProseMirror');
        if (shadowWritable instanceof HTMLElement) return shadowWritable;
      }
      return null;
    };

    const readValue = (el: HTMLElement): string => {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return el.value ?? '';
      if ('value' in el && typeof (el as HTMLInputElement & { value?: unknown }).value === 'string') {
        return String((el as HTMLInputElement & { value: string }).value ?? '');
      }
      return el.textContent ?? '';
    };

    const click = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      const rect = el.getBoundingClientRect();
      let x = rect.left + Math.min(Math.max(rect.width * 0.2, 12), rect.width / 2);
      let y = rect.top + Math.min(Math.max(rect.height * 0.5, 12), rect.height / 2);

      const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let textNode: Node | null = walker.nextNode();
      while (textNode) {
        const content = textNode.textContent?.trim() ?? '';
        if (content.length > 0) {
          const range = el.ownerDocument.createRange();
          range.selectNodeContents(textNode);
          const textRect = range.getBoundingClientRect();
          if (textRect.width > 0 || textRect.height > 0) {
            x = textRect.left + Math.min(Math.max(textRect.width * 0.15, 8), Math.max(textRect.width - 8, 8));
            y = textRect.top + Math.min(Math.max(textRect.height * 0.5, 8), Math.max(textRect.height - 4, 8));
            break;
          }
        }
        textNode = walker.nextNode();
      }
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      const topEl = el.ownerDocument.elementFromPoint(x, y) as HTMLElement | null;
      const target = topEl && el.contains(topEl) ? topEl : el;
      target.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      target.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      target.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      el.click();
    };

    const resolveActiveWritable = (doc: Document = document): HTMLElement | null => {
      const active = doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
      const normalized = resolveNearestWritable(active);
      return normalized && isVisible(normalized) && isWritable(normalized) ? normalized : null;
    };

    const findFallbackWritables = (doc: Document): HTMLElement[] =>
      Array.from(
        doc.querySelectorAll('input, textarea, body[contenteditable="true"], [contenteditable="true"], [role="textbox"], [role="document"], [data-slate-editor="true"], .ProseMirror'),
      ).filter((candidate): candidate is HTMLElement => candidate instanceof HTMLElement)
        .map((candidate) => resolveNearestWritable(candidate) ?? candidate)
        .filter((candidate): candidate is HTMLElement => !!candidate && isVisible(candidate) && isWritable(candidate));

    const resolveActivatedWritable = (
      doc: Document,
      seed: HTMLElement,
      mode: 'title' | 'body',
      timeoutMs: number,
    ): Promise<HTMLElement | null> => new Promise((innerResolve) => {
      const startedAt = Date.now();

      const tick = () => {
        const active = resolveActiveWritable(doc);
        if (active) {
          const activeMeta = metaText(active);
          const invalidForBody = mode === 'body' && (titleLikePattern.test(activeMeta) || authorLikePattern.test(activeMeta));
          const validForTitle = mode === 'title'
            ? titleLikePattern.test(activeMeta) || active.tagName === 'H1' || active.tagName === 'INPUT' || active.tagName === 'TEXTAREA'
            : true;
          if (!invalidForBody && validForTitle) {
            innerResolve(active);
            return;
          }
        }

        const seeded = resolveNearestWritable(seed);
        if (seeded && isVisible(seeded) && isWritable(seeded)) {
          const seededMeta = metaText(seeded);
          const invalidSeeded = mode === 'body' && (titleLikePattern.test(seededMeta) || authorLikePattern.test(seededMeta));
          if (!invalidSeeded && (mode === 'body' || titleLikePattern.test(seededMeta) || seeded.tagName === 'H1' || seeded.tagName === 'INPUT' || seeded.tagName === 'TEXTAREA')) {
            innerResolve(seeded);
            return;
          }
        }

        const seedRect = seed.getBoundingClientRect();
        const seedCenterX = seedRect.left + seedRect.width / 2;
        const seedCenterY = seedRect.top + seedRect.height / 2;
        const nearbyFallback = findFallbackWritables(doc)
          .filter((candidate) => {
            const meta = metaText(candidate);
            if (mode === 'body') {
              return !titleLikePattern.test(meta) && !authorLikePattern.test(meta);
            }
            return titleLikePattern.test(meta) || candidate.tagName === 'H1' || candidate.tagName === 'INPUT' || candidate.tagName === 'TEXTAREA';
          })
          .sort((left, right) => {
            const leftRect = left.getBoundingClientRect();
            const rightRect = right.getBoundingClientRect();
            const leftDistance = Math.hypot(leftRect.left + leftRect.width / 2 - seedCenterX, leftRect.top + leftRect.height / 2 - seedCenterY);
            const rightDistance = Math.hypot(rightRect.left + rightRect.width / 2 - seedCenterX, rightRect.top + rightRect.height / 2 - seedCenterY);
            let leftScore = leftDistance;
            let rightScore = rightDistance;
            if (mode === 'body' && bodyLikePattern.test(metaText(left))) leftScore -= 600;
            if (mode === 'body' && bodyLikePattern.test(metaText(right))) rightScore -= 600;
            if (mode === 'title' && titleLikePattern.test(metaText(left))) leftScore -= 600;
            if (mode === 'title' && titleLikePattern.test(metaText(right))) rightScore -= 600;
            return leftScore - rightScore;
          })[0] ?? null;
        if (nearbyFallback) {
          innerResolve(nearbyFallback);
          return;
        }

        if (Date.now() - startedAt > timeoutMs) {
          innerResolve(
            (seeded && isVisible(seeded) && isWritable(seeded) ? seeded : null) ??
            nearbyFallback ??
            null
          );
          return;
        }
        setTimeout(tick, 60);
      };

      tick();
    });

    const fillWritable = (
      el: HTMLElement,
      value: string,
      preferMarkdown: boolean,
      preferRichText = false,
    ): boolean => {
      const ownerDoc = el.ownerDocument;
      const ownerWin = ownerDoc.defaultView ?? window;
      const currentValue = readValue(el).replace(/\s+/g, ' ').trim();
      const normalizedTarget = value.replace(/\s+/g, ' ').trim();
      if (currentValue === normalizedTarget) return true;

      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, value);
        else el.value = value;
        const tracker = (el as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
        if (tracker) tracker.setValue('');
        el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: preferMarkdown ? 'insertFromPaste' : 'insertText', data: value }));
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: preferMarkdown ? 'insertFromPaste' : 'insertText', data: value }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      }

      if ('value' in el && typeof (el as HTMLInputElement & { value?: unknown }).value === 'string') {
        try {
          (el as HTMLInputElement & { value: string }).value = value;
        } catch {
          // Fall through to text insertion below.
        }
        el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: preferMarkdown ? 'insertFromPaste' : 'insertText', data: value }));
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: preferMarkdown ? 'insertFromPaste' : 'insertText', data: value }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      }

      el.focus();
      const selection = ownerWin.getSelection();
      if (selection) {
        const range = ownerDoc.createRange();
        range.selectNodeContents(el);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      ownerDoc.execCommand('delete', false);
      el.textContent = '';

      if (selection) {
        const range = ownerDoc.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      if (preferRichText && htmlText) {
        try {
          const dt = new DataTransfer();
          dt.setData('text/html', htmlText);
          dt.setData('text/plain', markdownText);
          el.dispatchEvent(new ClipboardEvent('paste', {
            bubbles: true,
            cancelable: true,
            clipboardData: dt,
          }));
        } catch {
          // Fall through.
        }
        if ((readValue(el).replace(/\s+/g, ' ').trim()) === normalizedBody) return true;
        if (ownerDoc.execCommand('insertHTML', false, htmlText)) return true;
      }

      if (preferMarkdown) {
        try {
          const dt = new DataTransfer();
          dt.setData('text/plain', markdownText);
          dt.setData('text/markdown', markdownText);
          dt.setData('text/x-markdown', markdownText);
          if (htmlText) dt.setData('text/html', htmlText);
          el.dispatchEvent(new ClipboardEvent('paste', {
            bubbles: true,
            cancelable: true,
            clipboardData: dt,
          }));
        } catch {
          // Fall through.
        }
        if ((readValue(el).replace(/\s+/g, ' ').trim()) === normalizedBody) return true;
        if (htmlText && ownerDoc.execCommand('insertHTML', false, htmlText)) return true;
      }

      if (ownerDoc.execCommand('insertText', false, value)) return true;
      el.textContent = value;
      el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: preferMarkdown ? 'insertFromPaste' : 'insertText', data: value }));
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: preferMarkdown ? 'insertFromPaste' : 'insertText', data: value }));
      return true;
    };

    const findTargetsInDocument = (doc: Document) => {
      const explicitTitle = Array.from(doc.querySelectorAll(titleSelector))
        .filter((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate));
      const explicitBody = Array.from(doc.querySelectorAll(bodySelector))
        .filter((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate));

      const findBestTitle = (): HTMLElement | null => {
        const candidates = (explicitTitle.length > 0 ? explicitTitle : Array.from(doc.querySelectorAll('h1, input, textarea, [contenteditable="true"], [role="textbox"]')).filter((candidate): candidate is HTMLElement => candidate instanceof HTMLElement))
          .map((candidate) => resolveNearestWritable(candidate) ?? candidate)
          .filter((candidate): candidate is HTMLElement => !!candidate && isVisible(candidate))
          .filter((candidate) => titleLikePattern.test(metaText(candidate)) || candidate.tagName === 'H1')
          .sort((left, right) => {
            const l = left.getBoundingClientRect();
            const r = right.getBoundingClientRect();
            let leftScore = l.top + l.left * 0.05;
            let rightScore = r.top + r.left * 0.05;
            if (titleLikePattern.test(metaText(left))) leftScore -= 3000;
            if (titleLikePattern.test(metaText(right))) rightScore -= 3000;
            return leftScore - rightScore;
          });
        return candidates[0] ?? null;
      };

      const findBestBody = (titleTarget: HTMLElement | null): HTMLElement | null => {
        const rawCandidates = explicitBody.length > 0
          ? explicitBody
          : findFallbackWritables(doc);
        const titleTop = titleTarget?.getBoundingClientRect().top ?? 0;
        const bodyCandidates = rawCandidates
          .filter((candidate) => candidate !== titleTarget)
          .map((candidate) => resolveNearestWritable(candidate) ?? candidate)
          .filter((candidate): candidate is HTMLElement => !!candidate && isVisible(candidate))
          .filter((candidate) => !titleLikePattern.test(metaText(candidate)) && !authorLikePattern.test(metaText(candidate)))
          .filter((candidate) => candidate.getBoundingClientRect().top >= titleTop - 12)
          .sort((left, right) => {
            const l = left.getBoundingClientRect();
            const r = right.getBoundingClientRect();
            let leftScore = l.top + l.left * 0.03 - Math.min(l.width, 1400) - Math.min(l.height * 3, 1800);
            let rightScore = r.top + r.left * 0.03 - Math.min(r.width, 1400) - Math.min(r.height * 3, 1800);
            if (bodyLikePattern.test(metaText(left))) leftScore -= 2500;
            if (bodyLikePattern.test(metaText(right))) rightScore -= 2500;
            return leftScore - rightScore;
          });
        return bodyCandidates[0] ?? null;
      };

      const titleTarget = title ? findBestTitle() : null;
      const bodyTarget = findBestBody(titleTarget);
      return { titleTarget, bodyTarget };
    };

    const poll = () => {
      let titleTarget: HTMLElement | null = null;
      let bodyTarget: HTMLElement | null = null;
      let bodyDoc: Document | null = document;

      ({ titleTarget, bodyTarget } = findTargetsInDocument(document));
      if (!bodyTarget) {
        for (const frame of Array.from(document.querySelectorAll('iframe'))) {
          try {
            const doc = frame.contentDocument;
            if (!doc) continue;
            const targets = findTargetsInDocument(doc);
            if (targets.bodyTarget) {
              titleTarget = titleTarget ?? targets.titleTarget;
              bodyTarget = targets.bodyTarget;
              bodyDoc = doc;
              break;
            }
          } catch {
            // Ignore cross-origin iframes.
          }
        }
      }

      if ((!title || titleTarget) && bodyTarget) {
        void (async () => {
          let titleOk = true;
          if (title && titleTarget) {
            click(titleTarget);
            const focusedTitle = await resolveActivatedWritable(titleTarget.ownerDocument, titleTarget, 'title', 1000);
            titleOk = !!focusedTitle && fillWritable(focusedTitle, title, false, false);
          }

          click(bodyTarget);
          const focusedBody = await resolveActivatedWritable(bodyDoc ?? document, bodyTarget, 'body', 1200);
          const bodyOk = !!focusedBody && fillWritable(focusedBody, markdownText, !preferRichBody, preferRichBody);
          resolve(titleOk && bodyOk);
        })();
        return;
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldFillWechatArticle(
  titleSelector: string,
  _bodySelector: string,
  title: string | undefined,
  markdownText: string,
  htmlText: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' && rect.width > 0 && rect.height > 0;
    };

    const setTextField = (el: HTMLInputElement | HTMLTextAreaElement, value: string): boolean => {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, value);
      else el.value = value;
      const tracker = (el as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
      if (tracker) tracker.setValue('');
      el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: value }));
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    };

    const fillProseMirror = (el: HTMLElement): boolean => {
      const ownerDoc = el.ownerDocument;
      const ownerWin = ownerDoc.defaultView ?? window;
      el.focus();
      const selection = ownerWin.getSelection();
      if (selection) {
        const range = ownerDoc.createRange();
        range.selectNodeContents(el);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      ownerDoc.execCommand('delete', false);
      el.innerHTML = '<section><span leaf=""><br class="ProseMirror-trailingBreak"></span></section>';

      if (selection) {
        const range = ownerDoc.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      try {
        const dt = new DataTransfer();
        dt.setData('text/plain', markdownText);
        dt.setData('text/markdown', markdownText);
        dt.setData('text/x-markdown', markdownText);
        if (htmlText) dt.setData('text/html', htmlText);
        el.dispatchEvent(new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        }));
      } catch {
        // Fall through.
      }

      if ((el.textContent ?? '').replace(/\s+/g, ' ').trim().length > 0) return true;
      if (htmlText && ownerDoc.execCommand('insertHTML', false, htmlText)) return true;
      if (ownerDoc.execCommand('insertText', false, markdownText)) return true;
      return false;
    };

    const poll = () => {
      const titleTarget = title
        ? Array.from(document.querySelectorAll(titleSelector)).find((candidate): candidate is HTMLInputElement | HTMLTextAreaElement =>
            (candidate instanceof HTMLInputElement || candidate instanceof HTMLTextAreaElement) && isVisible(candidate)
          ) ?? null
        : null;
      const bodyTarget = Array.from(document.querySelectorAll('div.ProseMirror[contenteditable="true"]'))
        .find((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate)) ?? null;

      if ((!title || titleTarget) && bodyTarget) {
        const titleOk = !title || (titleTarget ? setTextField(titleTarget, title) : false);
        const bodyOk = fillProseMirror(bodyTarget);
        resolve(titleOk && bodyOk);
        return;
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldFillMediumArticle(
  _titleSelector: string,
  _bodySelector: string,
  title: string | undefined,
  markdownText: string,
  _htmlText: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' && rect.width > 0 && rect.height > 0;
    };

    const updateMediumBlock = (el: HTMLElement, value: string): boolean => {
      const ownerDoc = el.ownerDocument;
      const editorRoot = el.closest('.postArticle-content[contenteditable="true"]') as HTMLElement | null;
      const existingDefault = el.querySelector('.defaultValue');
      if (existingDefault instanceof HTMLElement) {
        existingDefault.textContent = value;
      } else {
        el.textContent = value;
      }
      if (!el.querySelector('br')) {
        el.appendChild(ownerDoc.createElement('br'));
      }

      const payload = value.replace(/\r\n?/g, '\n');
      editorRoot?.dispatchEvent(new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertText',
        data: payload,
      }));
      editorRoot?.dispatchEvent(new InputEvent('input', {
        bubbles: true,
        inputType: 'insertText',
        data: payload,
      }));
      el.dispatchEvent(new InputEvent('input', {
        bubbles: true,
        inputType: 'insertText',
        data: payload,
      }));
      return true;
    };

    const poll = () => {
      const titleTarget = title
        ? Array.from(document.querySelectorAll('h3[data-testid="editorTitleParagraph"], h1[data-testid="editorTitleParagraph"], #title'))
          .find((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate)) ?? null
        : null;
      const bodyTarget = Array.from(document.querySelectorAll('p[data-testid="editorParagraphText"], p.graf[data-testid="editorParagraphText"]'))
        .find((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate)) ?? null;

      if ((!title || titleTarget) && bodyTarget) {
        const titleOk = !title || (titleTarget ? updateMediumBlock(titleTarget, title) : false);
        const bodyOk = updateMediumBlock(bodyTarget, markdownText);
        resolve(titleOk && bodyOk);
        return;
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldFillNaverBlogArticle(
  title: string | undefined,
  markdownText: string,
  htmlText: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    let titleFilled = !title?.trim();
    let bodyFilled = false;

    const normalize = (value: string): string => value.replace(/\s+/g, ' ').trim();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' && rect.width > 0 && rect.height > 0;
    };

    const click = (el: HTMLElement): void => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      const rect = el.getBoundingClientRect();
      const x = rect.left + Math.max(12, Math.min(rect.width * 0.25, rect.width - 12));
      const y = rect.top + Math.max(12, Math.min(rect.height * 0.5, rect.height - 8));
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      el.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      el.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      el.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      el.click();
    };

    const findSeed = (placeholder: string, fontClass: string): HTMLElement | null => {
      const candidates = Array.from(document.querySelectorAll('p.se-text-paragraph, span.__se_placeholder'))
        .filter((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate))
        .filter((candidate) => (candidate.textContent ?? '').includes(placeholder) || candidate.classList.contains(fontClass));
      if (candidates.length === 0) return null;
      return (candidates.find((candidate) => (candidate.textContent ?? '').includes(placeholder)) ?? candidates[0]) as HTMLElement;
    };

    const getInputBufferDoc = (): Document | null => {
      const frames = Array.from(document.querySelectorAll('iframe[id^="input_buffer"]'));
      for (const frame of frames) {
        if (!(frame instanceof HTMLIFrameElement)) continue;
        try {
          const doc = frame.contentDocument;
          if (doc) return doc;
        } catch {
          // Ignore inaccessible frames.
        }
      }
      return null;
    };

    const waitForInputBufferDoc = (timeoutMs: number): Promise<Document | null> => new Promise((innerResolve) => {
      const startedAt = Date.now();

      const tick = () => {
        const doc = getInputBufferDoc();
        if (doc) {
          innerResolve(doc);
          return;
        }
        if (Date.now() - startedAt > timeoutMs) {
          innerResolve(null);
          return;
        }
        setTimeout(tick, 50);
      };

      tick();
    });

    const dispatchTyping = (doc: Document, value: string, richHtml?: string): boolean => {
      const target = (doc.activeElement instanceof HTMLElement ? doc.activeElement : null) ?? doc.body;
      if (!target) return false;

      try {
        target.focus();
      } catch {
        // Ignore focus failures.
      }

      const selection = doc.getSelection();
      if (selection) {
        const range = doc.createRange();
        range.selectNodeContents(target);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      if (richHtml) {
        try {
          const dt = new DataTransfer();
          dt.setData('text/html', richHtml);
          dt.setData('text/plain', value);
          target.dispatchEvent(new ClipboardEvent('paste', {
            bubbles: true,
            cancelable: true,
            clipboardData: dt,
          }));
        } catch {
          // Fall through to execCommand path.
        }
        if (normalize(doc.body?.innerText ?? doc.body?.textContent ?? '').length > 0) return true;
        if (doc.execCommand('insertHTML', false, richHtml)) return true;
      }

      const lines = value.replace(/\r\n/g, '\n').split('\n');
      const insertLine = (line: string, isLast: boolean) => {
        target.dispatchEvent(new InputEvent('beforeinput', {
          bubbles: true,
          cancelable: true,
          inputType: 'insertText',
          data: line,
        }));
        const inserted = doc.execCommand('insertText', false, line);
        target.dispatchEvent(new InputEvent('input', {
          bubbles: true,
          inputType: 'insertText',
          data: line,
        }));
        if (!isLast) {
          target.dispatchEvent(new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: 'insertParagraph',
            data: null,
          }));
          doc.execCommand('insertParagraph', false);
          target.dispatchEvent(new InputEvent('input', {
            bubbles: true,
            inputType: 'insertParagraph',
            data: null,
          }));
        }
        return inserted;
      };

      let ok = false;
      lines.forEach((line, index) => {
        ok = insertLine(line, index === lines.length - 1) || ok;
      });

      target.dispatchEvent(new Event('change', { bubbles: true }));
      return ok;
    };

    const applyVisibleFallback = (seed: HTMLElement, value: string, richHtml?: string): boolean => {
      const paragraph = seed.closest('p.se-text-paragraph') as HTMLElement | null;
      const nodeSpan = paragraph?.querySelector('span.__se-node') as HTMLElement | null;

      if (nodeSpan) {
        if (richHtml && paragraph && seed.classList.contains('se-fs15')) {
          paragraph.innerHTML = richHtml;
        } else {
          nodeSpan.textContent = value;
        }
        paragraph?.querySelectorAll('span.__se_placeholder').forEach((placeholder) => placeholder.remove());
        paragraph?.dispatchEvent(new InputEvent('input', {
          bubbles: true,
          inputType: richHtml ? 'insertFromPaste' : 'insertText',
          data: value,
        }));
        paragraph?.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (paragraph) {
        paragraph.textContent = value;
        paragraph.dispatchEvent(new InputEvent('input', {
          bubbles: true,
          inputType: 'insertText',
          data: value,
        }));
        paragraph.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        seed.textContent = value;
      }

      const rootText = normalize(document.body?.innerText ?? document.body?.textContent ?? '');
      return rootText.includes(normalize(value).slice(0, Math.min(normalize(value).length, 24)));
    };

    const verifyInserted = (expected: string): boolean => {
      const normalizedExpected = normalize(expected);
      if (!normalizedExpected) return true;
      const docText = normalize(document.body?.innerText ?? document.body?.textContent ?? '');
      return docText.includes(normalizedExpected.slice(0, Math.min(normalizedExpected.length, 32)));
    };

    const fillByPlaceholder = async (
      placeholder: string,
      fontClass: string,
      value: string,
      richHtml?: string,
    ): Promise<boolean> => {
      const seed = findSeed(placeholder, fontClass);
      if (!seed) return false;
      click(seed);

      const bufferDoc = await waitForInputBufferDoc(500);
      if (!bufferDoc) {
        return applyVisibleFallback(seed, value, richHtml);
      }

      const inserted = dispatchTyping(bufferDoc, value, richHtml);
      return inserted || verifyInserted(value) || applyVisibleFallback(seed, value, richHtml);
    };

    const poll = () => {
      void (async () => {
        if (!titleFilled && title?.trim()) {
          titleFilled = await fillByPlaceholder('제목', 'se-fs32', title.trim());
        }

        if (titleFilled && !bodyFilled) {
          bodyFilled = await fillByPlaceholder(
            '글감과 함께 나의 일상을 기록해보세요!',
            'se-fs15',
            markdownText,
            htmlText || undefined,
          );
        }

        if (titleFilled && bodyFilled) {
          resolve(true);
          return;
        }

        if (Date.now() - start > waitMs) {
          resolve(false);
          return;
        }

        setTimeout(poll, 180);
      })();

    };

    poll();
  });
}

function mainWorldFillBaijiahaoDynamicComposer(text: string, waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    const normalizedTarget = text.replace(/\s+/g, ' ').trim();
    const expectedProbe = normalizedTarget.slice(0, Math.min(24, normalizedTarget.length));

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const normalizeComposer = (candidate: Element | null): HTMLElement | null => {
      if (!(candidate instanceof HTMLElement)) return null;
      const composer =
        (candidate.closest('textarea, [contenteditable="true"], [role="textbox"]') as HTMLElement | null) ??
        candidate;
      if (!isVisible(composer)) return null;
      if (
        composer instanceof HTMLTextAreaElement ||
        composer.getAttribute('contenteditable') === 'true' ||
        composer.getAttribute('role') === 'textbox'
      ) {
        return composer;
      }
      return null;
    };

    const scoreComposer = (composer: HTMLElement): number => {
      const rect = composer.getBoundingClientRect();
      const meta = [
        composer.getAttribute('placeholder') ?? '',
        composer.getAttribute('data-placeholder') ?? '',
        composer.getAttribute('aria-label') ?? '',
        composer.textContent ?? '',
        composer.closest('label, form, section, div')?.textContent ?? '',
      ]
        .join(' ')
        .toLowerCase();

      let score = 0;
      score -= Math.min(rect.width, 1400);
      score -= Math.min(rect.height * 2, 900);
      score += Math.abs(rect.left - Math.min(window.innerWidth * 0.18, 220));
      score += Math.abs(rect.top - Math.min(window.innerHeight * 0.28, 260));

      if (/作品描述|描述|content|正文|请输入/.test(meta)) score -= 900;
      if (/手机查看|发现|预览|规则中心|问题咨询/.test(meta)) score += 3000;
      if (rect.left > window.innerWidth * 0.62) score += 2500;
      if (rect.width < 260) score += 1500;
      return score;
    };

    const findComposer = (): HTMLElement | null => {
      const explicit = Array.from(
        document.querySelectorAll('textarea, [role="textbox"], [contenteditable="true"]'),
      )
        .map((el) => normalizeComposer(el))
        .filter((el): el is HTMLElement => !!el)
        .sort((a, b) => scoreComposer(a) - scoreComposer(b));

      return explicit[0] ?? null;
    };

    const verify = (): boolean => {
      if (!expectedProbe) return true;
      const bodyText = (document.body.innerText ?? document.body.textContent ?? '').replace(/\s+/g, ' ').trim();
      return bodyText.includes(expectedProbe);
    };

    const fillComposer = (composer: HTMLElement): void => {
      const ownerDoc = composer.ownerDocument;
      const ownerWin = ownerDoc.defaultView ?? window;
      const currentText =
        composer instanceof HTMLTextAreaElement
          ? composer.value.replace(/\s+/g, ' ').trim()
          : (composer.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (expectedProbe && currentText.includes(expectedProbe)) {
        resolve(true);
        return;
      }

      composer.scrollIntoView({ block: 'center', behavior: 'instant' });
      composer.focus();

      if (composer instanceof HTMLTextAreaElement) {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
        if (setter) setter.call(composer, text);
        else composer.value = text;
        composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
        composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
        composer.dispatchEvent(new Event('change', { bubbles: true }));
        setTimeout(() => resolve(verify()), 120);
        return;
      }

      setTimeout(() => {
        const selection = ownerWin.getSelection();
        if (selection) {
          const range = ownerDoc.createRange();
          range.selectNodeContents(composer);
          selection.removeAllRanges();
          selection.addRange(range);
        }

        ownerDoc.execCommand('delete', false);
        composer.textContent = '';

        try {
          const dt = new DataTransfer();
          dt.setData('text/plain', text);
          composer.dispatchEvent(new ClipboardEvent('paste', {
            bubbles: true,
            cancelable: true,
            clipboardData: dt,
          }));
        } catch {
          // Ignore and continue with text insertion fallbacks.
        }

        if (!verify()) {
          ownerDoc.execCommand('insertText', false, text);
        }
        if (!verify()) {
          composer.textContent = text;
        }

        composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
        composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
        composer.dispatchEvent(new Event('change', { bubbles: true }));

        setTimeout(() => resolve(verify()), 140);
      }, 60);
    };

    const poll = () => {
      const composer = findComposer();
      if (composer) {
        fillComposer(composer);
        return;
      }
      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldOpenSubstackComposer(kind: 'note' | 'article', waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    let clickedItemAt = 0;
    let clickedCreateAt = 0;

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' && rect.width > 0 && rect.height > 0;
    };

    const click = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: x,
        clientY: y,
        screenX: x,
        screenY: y,
      };
      const topEl = document.elementFromPoint(x, y) as HTMLElement | null;
      const clickTarget = topEl && el.contains(topEl) ? topEl : el;
      clickTarget.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      clickTarget.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      clickTarget.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      clickTarget.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      clickTarget.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      el.click();
    };

    const textOf = (el: Element): string => [
      (el as HTMLElement).innerText ?? '',
      el.getAttribute('aria-label') ?? '',
      el.getAttribute('placeholder') ?? '',
      el.getAttribute('data-placeholder') ?? '',
    ].join(' ').toLowerCase();

    const noteReady = (): boolean =>
      Array.from(document.querySelectorAll('div, section, article'))
        .some((el) => {
          if (!(el instanceof HTMLElement) || !isVisible(el)) return false;
          const text = textOf(el);
          return /drafts/.test(text) && /cancel/.test(text) && /post/.test(text);
        });
    const articleReady = (): boolean => {
      const selectors = [
        'textarea[placeholder="Title"]',
        'input[placeholder="Title"]',
        '[contenteditable="true"][data-placeholder="Title"]',
        '[contenteditable="true"][data-placeholder*="Start writing"]',
        '[contenteditable="true"][aria-label*="Start writing"]',
      ];
      if (selectors.some((selector) => document.querySelector(selector))) return true;
      return /\/publish\/post/.test(window.location.pathname);
    };

    const findCreateButton = (): HTMLElement | null => {
      const exact = document.querySelector('button[aria-label="Create"][aria-haspopup="menu"]');
      if (exact instanceof HTMLElement && isVisible(exact)) return exact;
      const fallback = Array.from(document.querySelectorAll('button[aria-haspopup="menu"], button, [role="button"]'))
        .find((el) => el instanceof HTMLElement && isVisible(el) && /create/i.test(textOf(el)));
      return fallback instanceof HTMLElement ? fallback : null;
    };

    const findNoteMenuItem = (): HTMLElement | null => {
      const exact = Array.from(document.querySelectorAll('button[role="menuitem"], [role="menuitem"]'))
        .find((el) => el instanceof HTMLElement && isVisible(el) && textOf(el).trim() === 'note');
      return exact instanceof HTMLElement ? exact : null;
    };

    const findArticleMenuItem = (): HTMLElement | null => {
      const exactAnchor = Array.from(document.querySelectorAll('a[role="menuitem"][href*="/publish/post"]'))
        .find((el) => el instanceof HTMLAnchorElement && isVisible(el));
      if (exactAnchor instanceof HTMLElement) return exactAnchor;
      const fallback = Array.from(document.querySelectorAll('[role="menuitem"]'))
        .find((el) => el instanceof HTMLElement && isVisible(el) && textOf(el).trim() === 'article');
      return fallback instanceof HTMLElement ? fallback : null;
    };

    const poll = () => {
      if (kind === 'note' && noteReady()) {
        resolve(true);
        return;
      }
      if (kind === 'article' && articleReady()) {
        resolve(true);
        return;
      }

      const menuItem = kind === 'note' ? findNoteMenuItem() : findArticleMenuItem();
      if (menuItem && Date.now() - clickedItemAt > 1_000) {
        clickedItemAt = Date.now();
        if (kind === 'article' && menuItem instanceof HTMLAnchorElement && /\/publish\/post/.test(menuItem.href)) {
          window.location.href = menuItem.href;
          setTimeout(poll, 500);
          return;
        }
        click(menuItem);
        setTimeout(poll, 300);
        return;
      }

      const createButton = findCreateButton();
      if (createButton && Date.now() - clickedCreateAt > 1_000) {
        clickedCreateAt = Date.now();
        click(createButton);
        setTimeout(poll, 350);
        return;
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldGetSubstackArticleHref(waitMs: number): Promise<string | false> {
  return new Promise((resolve) => {
    const start = Date.now();
    let clickedCreateAt = 0;

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' && rect.width > 0 && rect.height > 0;
    };

    const click = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: x,
        clientY: y,
        screenX: x,
        screenY: y,
      };
      const topEl = document.elementFromPoint(x, y) as HTMLElement | null;
      const clickTarget = topEl && el.contains(topEl) ? topEl : el;
      clickTarget.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      clickTarget.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      clickTarget.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      clickTarget.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      clickTarget.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      el.click();
    };

    const findCreateButton = (): HTMLElement | null => {
      const exact = document.querySelector('button[aria-label="Create"][aria-haspopup="menu"]');
      if (exact instanceof HTMLElement && isVisible(exact)) return exact;
      return null;
    };

    const poll = () => {
      const articleLink = Array.from(document.querySelectorAll('a[role="menuitem"][href*="/publish/post"]'))
        .find((el): el is HTMLAnchorElement => el instanceof HTMLAnchorElement && isVisible(el));
      if (articleLink?.href) {
        resolve(articleLink.href);
        return;
      }

      const createButton = findCreateButton();
      if (createButton && Date.now() - clickedCreateAt > 1_000) {
        clickedCreateAt = Date.now();
        click(createButton);
        setTimeout(poll, 300);
        return;
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldOpenLinkedInComposer(waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    let clickedAt = 0;

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const isReady = (): boolean => {
      const dialog = Array.from(document.querySelectorAll('div[role="dialog"]')).find((el) => isVisible(el));
      if (dialog) return true;
      const selectors = [
        'div[role="dialog"] div[data-test-id="editor-container"] div[contenteditable="true"]',
        'div[role="dialog"] div[role="textbox"][contenteditable="true"]',
        'div[role="dialog"] div[contenteditable="true"][aria-label*="text editor" i]',
      ];
      return selectors.some((selector) => Array.from(document.querySelectorAll(selector)).some((el) => isVisible(el)));
    };

    const normalizeClickable = (candidate: Element): HTMLElement | null => {
      const direct = candidate instanceof HTMLElement ? candidate : null;
      const clickable = direct?.closest('button, a, [role="button"], [tabindex]') as HTMLElement | null;
      const finalTarget = clickable ?? direct;
      if (!finalTarget || !isVisible(finalTarget)) return null;
      if (finalTarget.getAttribute('aria-disabled') === 'true') return null;
      if (finalTarget instanceof HTMLButtonElement && finalTarget.disabled) return null;
      if (finalTarget.closest('header, [role="search"], .global-nav, .search-global-typeahead')) return null;
      return finalTarget;
    };

    const click = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: x,
        clientY: y,
        screenX: x,
        screenY: y,
      };
      const target = document.elementFromPoint(x, y) as HTMLElement | null;
      const clickTarget = target && el.contains(target) ? target : el;
      clickTarget.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      clickTarget.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      clickTarget.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      clickTarget.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      clickTarget.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      el.click();
    };

    const textOf = (el: Element): string => [
      (el as HTMLElement).innerText ?? '',
      el.getAttribute('aria-label') ?? '',
      el.getAttribute('placeholder') ?? '',
    ].join(' ').toLowerCase();

    const findOpener = (): HTMLElement | null => {
      const explicitSelectors = [
        'button[aria-label*="Start a post"]',
        '[data-test-id="share-box-feed-entry-trigger"]',
        '[class*="share-box-feed-entry__trigger"]',
        '[class*="share-box-feed-entry__closed-share-box"]',
        '[class*="share-box-feed-entry__top-bar"]',
      ];

      const explicit = explicitSelectors
        .flatMap((selector) => Array.from(document.querySelectorAll(selector)))
        .map((el) => normalizeClickable(el))
        .filter((el): el is HTMLElement => !!el);
      if (explicit.length > 0) {
        return explicit.sort((a, b) => {
          const ar = a.getBoundingClientRect();
          const br = b.getBoundingClientRect();
          return ar.top - br.top || ar.left - br.left;
        })[0] ?? null;
      }

      const byText = Array.from(document.querySelectorAll('button, [role="button"], a, div'))
        .map((el) => normalizeClickable(el))
        .filter((el): el is HTMLElement => !!el)
        .filter((el) => /start a post|share a post|create a post|发帖|发布动态/.test(textOf(el)));

      return byText.sort((a, b) => {
        const ar = a.getBoundingClientRect();
        const br = b.getBoundingClientRect();
        const leftPenaltyA = ar.left < 260 ? 10_000 : 0;
        const leftPenaltyB = br.left < 260 ? 10_000 : 0;
        return (ar.top + leftPenaltyA) - (br.top + leftPenaltyB) || ar.left - br.left;
      })[0] ?? null;
    };

    const poll = () => {
      if (isReady()) {
        resolve(true);
        return;
      }

      const opener = findOpener();
      if (opener) {
        if (Date.now() - clickedAt > 1_000) {
          clickedAt = Date.now();
          click(opener);
        }
        setTimeout(poll, 250);
        return;
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldClickLinkedInImageButton(waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const click = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: x,
        clientY: y,
        screenX: x,
        screenY: y,
      };
      el.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      el.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      el.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      el.click();
    };

    const findButton = (): HTMLElement | null => {
      const direct = Array.from(document.querySelectorAll('div[role="dialog"] button, div[role="dialog"] [role="button"]'))
        .find((el) => el instanceof HTMLElement && isVisible(el) && /photo|image|media/i.test(`${el.getAttribute('aria-label') ?? ''} ${el.innerText}`));
      if (direct instanceof HTMLElement) return direct;

      const iconNode = Array.from(document.querySelectorAll('div[role="dialog"] use[href="#image-medium"], div[role="dialog"] use[xlink\\:href="#image-medium"]'))
        .find((el) => el instanceof SVGElement);
      if (iconNode instanceof Element) {
        const clickable = iconNode.closest('button, [role="button"], div[tabindex]') as HTMLElement | null;
        if (clickable && isVisible(clickable)) return clickable;
      }

      return null;
    };

    const poll = () => {
      const button = findButton();
      if (button) {
        click(button);
        resolve(true);
        return;
      }
      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldClickFacebookImageButton(waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const click = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: x,
        clientY: y,
        screenX: x,
        screenY: y,
      };
      const topmost = document.elementFromPoint(x, y) as HTMLElement | null;
      const target = topmost && el.contains(topmost) ? topmost : el;
      target.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      target.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      target.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      target.click();
    };

    const findButton = (): HTMLElement | null => {
      const exact = Array.from(document.querySelectorAll('[aria-label="Photo/video"][role="button"], [aria-label="照片/视频"][role="button"], [aria-label="相片/影片"][role="button"]'))
        .find((el): el is HTMLElement => el instanceof HTMLElement && isVisible(el));
      if (exact) return exact;

      const direct = Array.from(document.querySelectorAll('button, [role="button"], div[tabindex]'))
        .find((el): el is HTMLElement => {
          if (!(el instanceof HTMLElement) || !isVisible(el)) return false;
          const label = `${el.innerText} ${el.getAttribute('aria-label') ?? ''}`.toLowerCase();
          return /photo\/video|photo|image|picture|video|照片|图片|相片|相片\/影片|照片\/视频|相片\/视频/.test(label);
        });
      if (direct) return direct;

      const imageButton = Array.from(document.querySelectorAll('img[src*="5ak_tKfzmQv"], img[src*="rsrc.php"]'))
        .find((el) => el instanceof HTMLImageElement);
      if (imageButton instanceof Element) {
        const clickable = imageButton.closest('button, [role="button"], div[tabindex]') as HTMLElement | null;
        if (clickable && isVisible(clickable)) return clickable;
      }

      return null;
    };

    const poll = () => {
      const button = findButton();
      if (button) {
        click(button);
        resolve(true);
        return;
      }
      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldOpenFacebookMediaComposer(waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    let clickedAt = 0;

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const click = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      const topmost = document.elementFromPoint(x, y) as HTMLElement | null;
      const target = topmost && el.contains(topmost) ? topmost : el;
      target.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      target.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      target.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      target.click();
    };

    const isReady = (): boolean => {
      const dialog = Array.from(document.querySelectorAll('[role="dialog"]'))
        .find((el) => el instanceof HTMLElement && isVisible(el));
      if (dialog) return true;
      return Array.from(document.querySelectorAll('input[type="file"][accept*="image/heif"], input[type="file"][accept*="image/*"]'))
        .some((el) => el instanceof HTMLInputElement && !el.disabled);
    };

    const findPhotoButton = (): HTMLElement | null => {
      const exact = Array.from(document.querySelectorAll('[aria-label="Photo/video"][role="button"], [aria-label="照片/视频"][role="button"], [aria-label="相片/影片"][role="button"]'))
        .find((el): el is HTMLElement => el instanceof HTMLElement && isVisible(el));
      if (exact) return exact;

      const image = Array.from(document.querySelectorAll('img[src*="5ak_tKfzmQv"], img[src*="rsrc.php"]'))
        .find((el) => el instanceof HTMLImageElement);
      if (image instanceof Element) {
        const clickable = image.closest('[role="button"], button, div[tabindex]') as HTMLElement | null;
        if (clickable && isVisible(clickable)) return clickable;
      }

      return null;
    };

    const poll = () => {
      if (isReady()) {
        resolve(true);
        return;
      }

      const button = findPhotoButton();
      if (button && Date.now() - clickedAt > 1_000) {
        clickedAt = Date.now();
        click(button);
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldClickSubstackNoteImageButton(waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const click = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: x,
        clientY: y,
        screenX: x,
        screenY: y,
      };
      el.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      el.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      el.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      el.click();
    };

    const textOf = (el: HTMLElement): string =>
      [
        el.innerText ?? '',
        el.textContent ?? '',
        el.getAttribute('aria-label') ?? '',
        el.getAttribute('title') ?? '',
      ]
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();

    const findPopupRoot = (): HTMLElement | null =>
      Array.from(document.querySelectorAll('div, section, article'))
        .find((el): el is HTMLElement => {
          if (!(el instanceof HTMLElement) || !isVisible(el)) return false;
          const text = textOf(el);
          return /drafts/.test(text) && /cancel/.test(text) && /post/.test(text);
        }) ?? null;

    const findButton = (): HTMLElement | null => {
      const root = findPopupRoot();
      const scope = root ?? document.body;
      const direct = Array.from(scope.querySelectorAll('button, [role="button"]'))
        .find((el) => el instanceof HTMLElement && isVisible(el) && /image|photo|picture/i.test(`${el.getAttribute('aria-label') ?? ''} ${el.innerText}`));
      if (direct instanceof HTMLElement) return direct;

      const iconNode = Array.from(scope.querySelectorAll('svg.lucide-image'))
        .find((el) => el instanceof SVGElement);
      if (iconNode instanceof Element) {
        const clickable = iconNode.closest('button, [role="button"], div[tabindex]') as HTMLElement | null;
        if (clickable && isVisible(clickable)) return clickable;
      }

      return null;
    };

    const poll = () => {
      const button = findButton();
      if (button) {
        click(button);
        resolve(true);
        return;
      }
      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldPasteImagesIntoComposer(
  contentSelector: string,
  dataUrls: readonly string[],
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const dataUrlToFile = (dataUrl: string, filename: string): File => {
      const [header, data] = dataUrl.split(',');
      const mime = header.match(/:(.*?);/)?.[1] ?? 'application/octet-stream';
      const binary = atob(data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return new File([bytes], filename, { type: mime });
    };

    const normalizeEditor = (candidate: Element | null): HTMLElement | null => {
      if (!(candidate instanceof HTMLElement)) return null;
      const editor =
        candidate.closest('[contenteditable="true"], [role="textbox"], textarea') as HTMLElement | null ?? candidate;
      if (!isVisible(editor)) return null;
      if (
        editor instanceof HTMLTextAreaElement ||
        editor.getAttribute('contenteditable') === 'true' ||
        editor.getAttribute('role') === 'textbox'
      ) {
        return editor;
      }
      return null;
    };

    const findEditor = (): HTMLElement | null => {
      const direct = Array.from(document.querySelectorAll(contentSelector))
        .map((candidate) => normalizeEditor(candidate))
        .find((candidate): candidate is HTMLElement => !!candidate);
      if (direct) return direct;

      const active = normalizeEditor(document.activeElement);
      if (active) return active;

      return null;
    };

    const createPasteEvent = (dt: DataTransfer): Event => {
      try {
        return new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        });
      } catch {
        const event = new Event('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'clipboardData', { value: dt });
        Object.defineProperty(event, 'dataTransfer', { value: dt });
        return event;
      }
    };

    const attemptPaste = (editor: HTMLElement): boolean => {
      editor.focus();
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(editor);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      try {
        const dt = new DataTransfer();
        dataUrls.forEach((url, index) => dt.items.add(dataUrlToFile(url, `linkedin-image-${index}.png`)));
        const pasteEvent = createPasteEvent(dt);
        editor.dispatchEvent(pasteEvent);

      const active = normalizeEditor(document.activeElement);
      if (active && active !== editor) {
        active.dispatchEvent(createPasteEvent(dt));
      }

        try {
          editor.dispatchEvent(new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: 'insertFromPaste',
            dataTransfer: dt,
          }));
        } catch {
          // Ignore unsupported InputEvent payloads.
        }

        return true;
      } catch {
        return false;
      }
    };

    const poll = () => {
      const editor = findEditor();
      if (editor) {
        resolve(attemptPaste(editor));
        return;
      }
      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 80);
    };

    poll();
  });
}

function mainWorldClickNearestImageButton(
  contentSelector: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const normalizeEditor = (candidate: Element | null): HTMLElement | null => {
      if (!(candidate instanceof HTMLElement)) return null;
      const editor =
        candidate.closest('[contenteditable="true"], [role="textbox"], textarea, input[type="text"]') as HTMLElement | null
        ?? candidate;
      if (!isVisible(editor)) return null;
      if (
        editor instanceof HTMLTextAreaElement ||
        editor instanceof HTMLInputElement ||
        editor.getAttribute('contenteditable') === 'true' ||
        editor.getAttribute('role') === 'textbox'
      ) {
        return editor;
      }
      return null;
    };

    const findEditor = (): HTMLElement | null => {
      const direct = Array.from(document.querySelectorAll(contentSelector))
        .map((candidate) => normalizeEditor(candidate))
        .find((candidate): candidate is HTMLElement => !!candidate);
      if (direct) return direct;

      const active = normalizeEditor(document.activeElement);
      if (active) return active;

      return null;
    };

    const click = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: x,
        clientY: y,
        screenX: x,
        screenY: y,
      };
      el.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      el.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      el.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      el.click();
    };

    const scoreCandidate = (candidate: HTMLElement, editor: HTMLElement): number => {
      const rect = candidate.getBoundingClientRect();
      const editorRect = editor.getBoundingClientRect();
      const candidateX = rect.left + rect.width / 2;
      const candidateY = rect.top + rect.height / 2;
      const editorX = editorRect.left + editorRect.width / 2;
      const editorY = editorRect.top + editorRect.height / 2;
      let score = Math.hypot(candidateX - editorX, candidateY - editorY);

      const label = `${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''} ${candidate.getAttribute('title') ?? ''}`.toLowerCase();
      if (/(image|photo|picture|media|upload|图片|照片|相册|上传|图像|视频)/.test(label)) score -= 4_000;
      if (candidate.querySelector('input[type="file"]')) score -= 2_000;
      if (candidate.querySelector('svg, img')) score -= 500;
      if ((candidate.innerText ?? '').trim().length > 20) score += 1_000;
      if (rect.width > 160 || rect.height > 100) score += 700;
      if (Math.abs(candidateY - editorY) > 240) score += 1_200;
      return score;
    };

    const findButton = (): HTMLElement | null => {
      const editor = findEditor();
      if (!editor) return null;

      const candidates = Array.from(document.querySelectorAll('button, [role="button"], [tabindex], label'))
        .filter((candidate): candidate is HTMLElement => {
          if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
          if (candidate === editor || candidate.contains(editor) || editor.contains(candidate)) return false;
          const rect = candidate.getBoundingClientRect();
          return rect.width <= 180 && rect.height <= 120;
        });

      const best = candidates
        .slice()
        .sort((left, right) => scoreCandidate(left, editor) - scoreCandidate(right, editor))[0] ?? null;

      if (!best) return null;
      return scoreCandidate(best, editor) < 3_500 ? best : null;
    };

    const poll = () => {
      const button = findButton();
      if (button) {
        click(button);
        resolve(true);
        return;
      }
      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 80);
    };

    poll();
  });
}

function mainWorldOpenDouyinImagePostTab(waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    let clickedAt = 0;

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const click = (el: HTMLElement) => {
      const target = (el.closest('button, a, [role="tab"], [role="button"], div') as HTMLElement | null) ?? el;
      target.scrollIntoView({ block: 'center', behavior: 'instant' });
      target.focus();
      const rect = target.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      target.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      target.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      target.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      target.click();
    };

    const isReady = (): boolean => {
      const bodyText = document.body.innerText;
      return /上传图文|作品描述|编辑图片|已添加\d+张图片|图片格式|最多支持上传35张图片|清空并重新上传/.test(bodyText);
    };

    const findTab = (): HTMLElement | null => {
      return Array.from(document.querySelectorAll('div, button, a, span'))
        .find((el): el is HTMLElement => el instanceof HTMLElement && isVisible(el) && el.innerText.trim() === '发布图文') ?? null;
    };

    const poll = () => {
      if (isReady()) {
        resolve(true);
        return;
      }

      const tab = findTab();
      if (tab && Date.now() - clickedAt > 600) {
        clickedAt = Date.now();
        click(tab);
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }

      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldOpenXiaohongshuTextImagePost(waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    let clickedAt = 0;

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const click = (el: HTMLElement) => {
      const target = (el.closest('button, a, [role="button"], [tabindex], div') as HTMLElement | null) ?? el;
      target.focus();
      const rect = target.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      target.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      target.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      target.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      target.click();
    };

    const isReady = (): boolean => {
      return Array.from(document.querySelectorAll('input[type="file"], textarea, div[contenteditable="true"]')).some((candidate) => {
        if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
        const text = `${candidate.getAttribute('placeholder') ?? ''} ${candidate.getAttribute('data-placeholder') ?? ''} ${candidate.getAttribute('aria-label') ?? ''}`;
        return candidate instanceof HTMLInputElement ||
          /正文|描述|内容/.test(text);
      });
    };

    const findAction = (): HTMLElement | null => {
      return Array.from(document.querySelectorAll('button, div, span, a'))
        .find((el): el is HTMLElement => el instanceof HTMLElement && isVisible(el) && /文字配图/.test(el.innerText.trim())) ?? null;
    };

    const poll = () => {
      if (isReady()) {
        resolve(true);
        return;
      }

      const action = findAction();
      if (action && Date.now() - clickedAt > 600) {
        clickedAt = Date.now();
        click(action);
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }

      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldOpenXiaohongshuArticleEditor(waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    let clickedAt = 0;

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const click = (el: HTMLElement) => {
      const target = (el.closest('button, a, [role="button"], [tabindex], div') as HTMLElement | null) ?? el;
      target.scrollIntoView({ block: 'center', behavior: 'instant' });
      target.focus();
      const rect = target.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      target.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      target.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      target.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      target.click();
    };

    const isReady = (): boolean => {
      const titleReady = Array.from(document.querySelectorAll('textarea.d-text[placeholder*="输入标题"], textarea[placeholder*="输入标题"]'))
        .some((candidate) => candidate instanceof HTMLElement && isVisible(candidate));
      const bodyReady = Array.from(document.querySelectorAll('div.tiptap.ProseMirror[contenteditable="true"], p[data-placeholder*="输入文字"]'))
        .some((candidate) => candidate instanceof HTMLElement && isVisible(candidate));
      return titleReady && bodyReady;
    };

    const findAction = (): HTMLElement | null => {
      const primary = Array.from(document.querySelectorAll('button, a, [role="button"]'))
        .find((el): el is HTMLElement =>
          el instanceof HTMLElement &&
          isVisible(el) &&
          /新的创作/.test(el.innerText.replace(/\s+/g, ' ').trim()),
        );
      if (primary) return primary;

      const spanTrigger = Array.from(document.querySelectorAll('span, div'))
        .find((el): el is HTMLElement =>
          el instanceof HTMLElement &&
          isVisible(el) &&
          /新的创作/.test(el.innerText.replace(/\s+/g, ' ').trim()),
        );
      if (spanTrigger) {
        const button = spanTrigger.closest('button, a, [role="button"]');
        if (button instanceof HTMLElement && isVisible(button)) return button;
      }

      return Array.from(document.querySelectorAll('button, a, [role="button"]'))
        .find((el): el is HTMLElement =>
          el instanceof HTMLElement &&
          isVisible(el) &&
          /导入链接/.test(el.innerText.replace(/\s+/g, ' ').trim()),
        ) ?? null;
    };

    const poll = () => {
      if (isReady()) {
        resolve(true);
        return;
      }

      const action = findAction();
      if (action && Date.now() - clickedAt > 700) {
        clickedAt = Date.now();
        click(action);
      }

      if (Date.now() - start > waitMs) {
        resolve(isReady());
        return;
      }

      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldOpenKuaishouImagePostTab(waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    let clickedAt = 0;

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const click = (el: HTMLElement) => {
      const target = (el.closest('button, a, [role="tab"], [role="button"], div') as HTMLElement | null) ?? el;
      target.scrollIntoView({ block: 'center', behavior: 'instant' });
      target.focus();
      const rect = target.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      target.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      target.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      target.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      target.click();
    };

    const isReady = (): boolean => {
      const bodyText = document.body.innerText;
      return /上传图文|拖拽图片到此处或点击上传|上传图片|作品描述|编辑图片|添加图片|清空并重新上传/.test(bodyText);
    };

    const findTab = (): HTMLElement | null => {
      return Array.from(document.querySelectorAll('div, button, a, span'))
        .find((el): el is HTMLElement => el instanceof HTMLElement && isVisible(el) && /上传图文/.test(el.innerText.trim())) ?? null;
    };

    const poll = () => {
      if (isReady()) {
        resolve(true);
        return;
      }

      const tab = findTab();
      if (tab && Date.now() - clickedAt > 600) {
        clickedAt = Date.now();
        click(tab);
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }

      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldPrepareXiaoheiheComposer(waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    let clickedAt = 0;

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const click = (el: HTMLElement) => {
      const target = (el.closest('button, a, [role="tab"], [role="button"], div') as HTMLElement | null) ?? el;
      target.scrollIntoView({ block: 'center', behavior: 'instant' });
      target.focus();
      target.click();
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, button: 0 }));
    };

    const isReady = (): boolean => {
      return window.location.href.includes('/image_text') &&
        (/填写标题|正文文案|发布设置|关联社区|关联话题/.test(document.body.innerText) ||
          !!document.querySelector('input[placeholder*="标题"], textarea[placeholder*="正文"], textarea[placeholder*="文案"], [contenteditable="true"]'));
    };

    const findContinueEdit = (): HTMLElement | null => {
      return Array.from(document.querySelectorAll('button, a, div, span'))
        .find((el): el is HTMLElement => el instanceof HTMLElement && isVisible(el) && /继续编辑/.test(el.innerText)) ?? null;
    };

    const findImageTab = (): HTMLElement | null => {
      return Array.from(document.querySelectorAll('button, a, div, span'))
        .find((el): el is HTMLElement => el instanceof HTMLElement && isVisible(el) && el.innerText.trim() === '发布图文') ?? null;
    };

    const findLeaveConfirm = (): HTMLElement | null => {
      return Array.from(document.querySelectorAll('button, a, div, span'))
        .find((el): el is HTMLElement => el instanceof HTMLElement && isVisible(el) && el.innerText.trim() === '离开') ?? null;
    };

    const findLeaveCancel = (): HTMLElement | null => {
      return Array.from(document.querySelectorAll('button, a, div, span'))
        .find((el): el is HTMLElement => el instanceof HTMLElement && isVisible(el) && el.innerText.trim() === '取消') ?? null;
    };

    const poll = () => {
      if (isReady()) {
        resolve(true);
        return;
      }

      const leaveCancel = findLeaveCancel();
      if (leaveCancel && isReady()) {
        click(leaveCancel);
        resolve(true);
        return;
      }

      const leaveConfirm = findLeaveConfirm();
      if (leaveConfirm && !window.location.href.includes('/image_text') && Date.now() - clickedAt > 600) {
        clickedAt = Date.now();
        click(leaveConfirm);
      }

      const continueButton = findContinueEdit();
      if (continueButton && Date.now() - clickedAt > 600) {
        clickedAt = Date.now();
        click(continueButton);
      }

      const imageTab = findImageTab();
      if (imageTab && !window.location.href.includes('/image_text') && Date.now() - clickedAt > 600) {
        clickedAt = Date.now();
        click(imageTab);
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }

      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldClickSelector(selector: string, waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const click = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      el.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      el.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      el.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      el.click();
    };

    const poll = () => {
      const target = Array.from(document.querySelectorAll(selector))
        .find((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate));
      if (target) {
        click(target);
        resolve(true);
        return;
      }
      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 80);
    };

    poll();
  });
}

function mainWorldClickImageButtonNearHints(
  hints: readonly string[],
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    const lowerHints = hints.map((hint) => hint.toLowerCase());

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const click = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      el.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      el.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      el.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      el.click();
    };

    const findAnchor = (): HTMLElement | null => {
      const candidates = Array.from(document.querySelectorAll('div, button, a, span, p, textarea'))
        .filter((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate));
      const matches = candidates
        .map((candidate) => {
          const meta = [
            candidate.innerText ?? '',
            candidate.textContent ?? '',
            candidate.getAttribute('placeholder') ?? '',
            candidate.getAttribute('data-placeholder') ?? '',
            candidate.getAttribute('aria-label') ?? '',
          ].join(' ').toLowerCase();
          if (!lowerHints.some((hint) => meta.includes(hint))) return null;
          const rect = candidate.getBoundingClientRect();
          let score = rect.top;
          if (rect.top < window.innerHeight * 0.55) score -= 500;
          if (rect.width > 180) score -= 200;
          return { candidate, score };
        })
        .filter((match): match is { candidate: HTMLElement; score: number } => !!match)
        .sort((a, b) => a.score - b.score);
      return matches[0]?.candidate ?? null;
    };

    const findButton = (): HTMLElement | null => {
      const anchor = findAnchor();
      if (!anchor) return null;
      const anchorRect = anchor.getBoundingClientRect();
      const candidates = Array.from(document.querySelectorAll('button, [role="button"], [tabindex], label, div'))
        .filter((candidate): candidate is HTMLElement => {
          if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
          if (candidate.contains(anchor) || anchor.contains(candidate)) return false;
          const rect = candidate.getBoundingClientRect();
          const nearHorizontally = rect.left <= anchorRect.right + 240 && rect.right >= anchorRect.left - 40;
          const nearVertically = rect.top >= anchorRect.bottom - 10 && rect.top <= anchorRect.bottom + 120;
          if (!nearHorizontally || !nearVertically) return false;
          if (rect.width > 80 || rect.height > 80) return false;
          return !!candidate.querySelector('svg, img') || /图|图片|照片|photo|image/i.test(`${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''}`);
        })
        .sort((left, right) => {
          const l = left.getBoundingClientRect();
          const r = right.getBoundingClientRect();
          const ls = Math.abs(l.left - anchorRect.left) + Math.abs(l.top - anchorRect.bottom) * 2;
          const rs = Math.abs(r.left - anchorRect.left) + Math.abs(r.top - anchorRect.bottom) * 2;
          return ls - rs;
        });
      return candidates[0] ?? null;
    };

    const poll = () => {
      const button = findButton();
      if (button) {
        click(button);
        resolve(true);
        return;
      }
      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 80);
    };

    poll();
  });
}

function mainWorldFillSubstackNoteComposer(text: string, htmlText: string, waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    const normalizedExpected = (() => {
      if (htmlText.trim()) {
        const probe = document.createElement('div');
        probe.innerHTML = htmlText;
        const plain = (probe.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (plain) return plain;
      }
      return text.replace(/\s+/g, ' ').trim();
    })();
    const expectedProbe = normalizedExpected.slice(0, Math.min(24, normalizedExpected.length));

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const normalizeComposer = (candidate: Element | null): HTMLElement | null => {
      if (!(candidate instanceof HTMLElement)) return null;
      const composer = candidate.closest('[contenteditable="true"], [role="textbox"], textarea') as HTMLElement | null ?? candidate;
      if (!isVisible(composer)) return null;
      if (
        composer instanceof HTMLTextAreaElement ||
        composer.getAttribute('contenteditable') === 'true' ||
        composer.getAttribute('role') === 'textbox'
      ) {
        return composer;
      }
      return null;
    };

    const popupRoot = (): HTMLElement | null =>
      Array.from(document.querySelectorAll('div, section, article'))
        .find((el): el is HTMLElement => {
          if (!(el instanceof HTMLElement) || !isVisible(el)) return false;
          const textOfEl = [
            el.innerText ?? '',
            el.getAttribute('aria-label') ?? '',
          ].join(' ').toLowerCase();
          return /drafts/.test(textOfEl) && /cancel/.test(textOfEl) && /post/.test(textOfEl);
        }) ?? null;

    const findComposerRoot = (): HTMLElement | null => {
      const root = popupRoot();
      if (!root) return null;
      const scope: ParentNode = root;
      const exact = Array.from(scope.querySelectorAll(
        'div.tiptap.ProseMirror.feedCommentBodyInner-AOzMIC[contenteditable="true"], div.tiptap.ProseMirror[class*="feedCommentBodyInner"][contenteditable="true"]',
      ))
        .map((el) => normalizeComposer(el))
        .find((el): el is HTMLElement => !!el);
      if (exact) return exact;

      const noteSurface = Array.from(scope.querySelectorAll(
        '[contenteditable="true"], [role="textbox"], textarea, div.ProseMirror[contenteditable="true"]',
      ))
        .map((el) => normalizeComposer(el))
        .filter((el): el is HTMLElement => !!el)
        .sort((a, b) => {
          const ar = a.getBoundingClientRect();
          const br = b.getBoundingClientRect();
          return ar.top - br.top || ar.left - br.left;
        })[0];
      if (noteSurface) return noteSurface;

      const active = normalizeComposer(document.activeElement);
      if (active && active.closest('div, section, article') === root) return active;

      return null;
    };

    const fillComposer = (composer: HTMLElement) => {
      const target = (composer.querySelector('p[data-placeholder], p, div') as HTMLElement | null) ?? composer;
      target.scrollIntoView({ block: 'center', behavior: 'instant' });
      const rect = target.getBoundingClientRect();
      const x = rect.left + Math.min(24, Math.max(8, rect.width * 0.2));
      const y = rect.top + Math.min(24, Math.max(8, rect.height * 0.5));
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      target.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      target.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      target.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      target.click();
      composer.focus();
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(composer);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      try {
        const dt = new DataTransfer();
        dt.setData('text/plain', text);
        dt.setData(
          'text/html',
          htmlText.trim() || `<p>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`,
        );
        composer.dispatchEvent(new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        }));
      } catch {
        // Ignore and continue with text insertion fallbacks.
      }

      const currentText = (composer.textContent ?? '').trim();
      const alreadyInserted = !expectedProbe || currentText.replace(/\s+/g, ' ').trim().includes(expectedProbe);
      if (!alreadyInserted) {
        if (htmlText.trim() && document.execCommand('insertHTML', false, htmlText)) {
          // Prefer rich text insertion when the editor accepts HTML.
        } else if (!document.execCommand('insertText', false, text)) {
          const activeSelection = window.getSelection();
          if (activeSelection && activeSelection.rangeCount > 0) {
            const range = activeSelection.getRangeAt(0);
            range.deleteContents();
            range.insertNode(document.createTextNode(text));
            range.collapse(false);
            activeSelection.removeAllRanges();
            activeSelection.addRange(range);
          } else {
            composer.textContent = text;
          }
        }
      }

      composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: htmlText.trim() ? 'insertFromPaste' : 'insertText', data: text }));
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: htmlText.trim() ? 'insertFromPaste' : 'insertText', data: text }));
      composer.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
    };

    const poll = () => {
      const composer = findComposerRoot();
      if (composer) {
        fillComposer(composer);
        setTimeout(() => {
          const finalText = (composer.textContent ?? '').replace(/\s+/g, ' ').trim();
          resolve(!expectedProbe || finalText.includes(expectedProbe));
        }, 160);
        return;
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldClickThreadsImageButton(waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const click = (target: HTMLElement) => {
      const clickable = target.closest('button, a, [role="button"], [tabindex]') as HTMLElement | null ?? target;
      clickable.scrollIntoView({ block: 'center', behavior: 'instant' });
      clickable.focus();
      const rect = clickable.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: x,
        clientY: y,
        screenX: x,
        screenY: y,
      };
      clickable.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      clickable.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      clickable.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      clickable.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      clickable.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      clickable.click();
    };

    const findPopupRoot = (): HTMLElement | null =>
      Array.from(document.querySelectorAll('div[role="dialog"], div, section, article'))
        .find((el): el is HTMLElement => {
          if (!(el instanceof HTMLElement) || !isVisible(el)) return false;
          const text = `${el.innerText ?? ''} ${el.getAttribute('aria-label') ?? ''}`.toLowerCase();
          return /new thread/.test(text) && /cancel/.test(text) && /post/.test(text);
        }) ?? null;

    const findButton = (): HTMLElement | null => {
      const root = findPopupRoot();
      if (!root) return null;
      const scope = root ?? document.body;
      const exactSvg = scope.querySelector('svg[aria-label="Attach media"], svg[role="img"][aria-label="Attach media"]');
      if (exactSvg instanceof Element) {
        const clickable = exactSvg.closest('button, [role="button"], [tabindex]') as HTMLElement | null;
        if (clickable && isVisible(clickable)) return clickable;
      }

      const buttons = Array.from(scope.querySelectorAll('div[role="button"], button, [tabindex]'));
      const direct = buttons.find((candidate): candidate is HTMLElement => {
        if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
        const label = `${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''}`.toLowerCase();
        return /attach media|image|photo|picture|图片|照片/.test(label);
      });
      if (direct) return direct;

      const iconNode = Array.from(scope.querySelectorAll('svg'))
        .find((svg) => {
          const use = svg.querySelector('use');
          const href = use?.getAttribute('href') ?? use?.getAttribute('xlink:href') ?? '';
          if (/image|photo|picture/i.test(href)) return true;
          const text = `${svg.getAttribute('aria-label') ?? ''} ${svg.outerHTML}`.toLowerCase();
          return /attach media|image|photo|picture/.test(text);
        });
      if (iconNode instanceof Element) {
        const clickable = iconNode.closest('button, [role="button"], [tabindex]') as HTMLElement | null;
        if (clickable && isVisible(clickable)) return clickable;
      }

      return null;
    };

    const poll = () => {
      const button = findButton();
      if (button) {
        click(button);
        resolve(true);
        return;
      }
      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldEnsureThreadsIntentText(
  text: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const findPopupRoot = (): HTMLElement | null =>
      Array.from(document.querySelectorAll('div[role="dialog"], div, section, article'))
        .find((el): el is HTMLElement => {
          if (!(el instanceof HTMLElement) || !isVisible(el)) return false;
          const textOfEl = `${el.innerText ?? ''} ${el.getAttribute('aria-label') ?? ''}`.toLowerCase();
          return /new thread/.test(textOfEl) && /cancel/.test(textOfEl) && /post/.test(textOfEl);
        }) ?? null;

    const findComposer = (): HTMLElement | null => {
      const root = findPopupRoot();
      if (!root) return null;
      const candidates = Array.from(root.querySelectorAll('div[role="textbox"], div[contenteditable="true"]'));
      return candidates.find((candidate): candidate is HTMLElement => {
        if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
        const rect = candidate.getBoundingClientRect();
        return rect.width > 200;
      }) ?? null;
    };

    const normalizeText = (value: string): string =>
      value.replace(/\s+/g, ' ').trim();

    const ensureText = (composer: HTMLElement): boolean => {
      const currentText = normalizeText(composer.innerText ?? composer.textContent ?? '');
      const expected = normalizeText(text);
      if (currentText === expected || currentText.includes(expected)) {
        return true;
      }

      composer.focus();
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(composer);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      if (!document.execCommand('insertText', false, text)) {
        composer.textContent = text;
      }

      composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
      const finalText = normalizeText(composer.innerText ?? composer.textContent ?? '');
      return finalText === expected || finalText.includes(expected);
    };

    const poll = () => {
      const composer = findComposer();
      if (composer) {
        resolve(ensureText(composer));
        return;
      }
      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 50);
    };

    poll();
  });
}

function mainWorldInstallTwitterSubmitProbe(): boolean {
  const key = '__contentSyncTwitterSubmitProbe__';
  const win = window as unknown as Window & {
    [key: string]: {
      installed?: boolean;
      status?: 'idle' | 'pending' | 'success' | 'error';
      error?: string;
      lastUrl?: string;
      observedAt?: number;
      completedAt?: number;
    };
  };

  const state = win[key] ?? {};
  state.status = 'idle';
  state.error = undefined;
  state.lastUrl = undefined;
  state.observedAt = undefined;
  state.completedAt = undefined;

  if (state.installed) {
    win[key] = state;
    return true;
  }

  const isCreatePostRequest = (url: string): boolean =>
    /\/i\/api\/graphql\/[^/]+\/(CreateTweet|CreateNoteTweet|TweetCreate|CreateScheduledTweet)/i.test(url);

  const markPending = (url: string): void => {
    state.status = 'pending';
    state.error = undefined;
    state.lastUrl = url;
    state.observedAt = Date.now();
  };

  const markResult = (ok: boolean, error?: string): void => {
    state.status = ok ? 'success' : 'error';
    state.error = ok ? undefined : (error ?? 'Unknown Twitter publish error');
    state.completedAt = Date.now();
  };

  const inspectPayload = async (response: Response): Promise<{ ok: boolean; error?: string }> => {
    if (!response.ok) {
      return { ok: false, error: `Twitter publish HTTP ${response.status}` };
    }

    try {
      const payload = await response.clone().json() as {
        errors?: Array<{ message?: string }>;
        data?: Record<string, unknown>;
      };
      if (Array.isArray(payload.errors) && payload.errors.length > 0) {
        return { ok: false, error: payload.errors.map((item) => item.message).filter(Boolean).join('; ') || 'Twitter publish rejected' };
      }
    } catch {
      // Some successful responses are empty/non-JSON; HTTP 200 is enough in that case.
    }

    return { ok: true };
  };

  const originalFetch = window.fetch.bind(window);
  window.fetch = async (...args: Parameters<typeof fetch>): Promise<Response> => {
    const url = typeof args[0] === 'string' ? args[0] : args[0] instanceof Request ? args[0].url : '';
    const matches = isCreatePostRequest(url);
    if (matches) markPending(url);

    try {
      const response = await originalFetch(...args);
      if (matches) {
        const result = await inspectPayload(response);
        markResult(result.ok, result.error);
      }
      return response;
    } catch (error) {
      if (matches) markResult(false, String(error));
      throw error;
    }
  };

  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function patchedOpen(
    this: XMLHttpRequest & { __contentSyncUrl__?: string },
    method: string,
    url: string | URL,
    async?: boolean,
    username?: string | null,
    password?: string | null,
  ): void {
    this.__contentSyncUrl__ = String(url);
    return originalOpen.call(this, method, url, async ?? true, username ?? null, password ?? null);
  };

  XMLHttpRequest.prototype.send = function patchedSend(
    this: XMLHttpRequest & { __contentSyncUrl__?: string },
    body?: Document | XMLHttpRequestBodyInit | null,
  ): void {
    const url = this.__contentSyncUrl__ ?? '';
    const matches = isCreatePostRequest(url);
    if (matches) markPending(url);

    this.addEventListener('loadend', () => {
      if (!matches) return;

      if (this.status < 200 || this.status >= 300) {
        markResult(false, `Twitter publish HTTP ${this.status}`);
        return;
      }

      try {
        const payload = JSON.parse(this.responseText) as { errors?: Array<{ message?: string }> };
        if (Array.isArray(payload.errors) && payload.errors.length > 0) {
          markResult(false, payload.errors.map((item) => item.message).filter(Boolean).join('; ') || 'Twitter publish rejected');
          return;
        }
      } catch {
        // Ignore parse errors; HTTP 2xx is enough.
      }

      markResult(true);
    }, { once: true });

    return originalSend.call(this, body);
  };

  state.installed = true;
  win[key] = state;
  return true;
}

function mainWorldWaitForTwitterSubmitProbe(timeoutMs: number): Promise<{ status: 'success' | 'error' | 'no_signal'; error?: string }> {
  return new Promise((resolve) => {
    const key = '__contentSyncTwitterSubmitProbe__';
    const win = window as unknown as Window & {
      [key: string]: {
        status?: 'idle' | 'pending' | 'success' | 'error';
        error?: string;
      };
    };
    const start = Date.now();

    const poll = () => {
      const state = win[key];
      if (state?.status === 'success') {
        resolve({ status: 'success' });
        return;
      }

      if (state?.status === 'error') {
        resolve({ status: 'error', error: state.error });
        return;
      }

      if (Date.now() - start > timeoutMs) {
        resolve({ status: 'no_signal' });
        return;
      }

      setTimeout(poll, 20);
    };

    poll();
  });
}

/**
 * Install a fetch/XHR hook to detect Weibo publish API responses.
 * Mirrors the Twitter probe pattern but matches Weibo endpoints.
 */
function mainWorldInstallWeiboSubmitProbe(): boolean {
  const key = '__contentSyncWeiboSubmitProbe__';
  const win = window as unknown as Window & {
    [key: string]: {
      installed?: boolean;
      status?: 'idle' | 'pending' | 'success' | 'error';
      error?: string;
      lastUrl?: string;
      observedAt?: number;
      completedAt?: number;
    };
  };

  const state = win[key] ?? {};
  state.status = 'idle';
  state.error = undefined;
  state.lastUrl = undefined;
  state.observedAt = undefined;
  state.completedAt = undefined;

  if (state.installed) {
    win[key] = state;
    return true;
  }

  const isWeiboPublishRequest = (url: string): boolean =>
    /\/(?:ajax|api)\/statuses\/(?:update|send|create)\b/i.test(url) ||
    /\/(?:ajax|api)\/mblog\/(?:update|send|create)\b/i.test(url);

  const markPending = (url: string): void => {
    state.status = 'pending';
    state.error = undefined;
    state.lastUrl = url;
    state.observedAt = Date.now();
  };

  const markResult = (ok: boolean, error?: string): void => {
    state.status = ok ? 'success' : 'error';
    state.error = ok ? undefined : (error ?? 'Weibo publish error');
    state.completedAt = Date.now();
  };

  const parseWeiboResponse = (payload: Record<string, unknown>): { ok: boolean; error?: string } => {
    const ok = payload.ok as number | undefined;
    const errno = payload.errno as number | undefined;
    const errorField = payload.error as string | undefined;
    const msg = payload.msg as string | undefined;
    const data = payload.data as { id?: string | number; mid?: string | number } | undefined;

    if (ok === 0 || errno || errorField) {
      return { ok: false, error: msg || errorField || 'Weibo publish rejected' };
    }

    if (ok === 1 || data?.id || data?.mid) {
      return { ok: true };
    }

    return { ok: true };
  };

  const inspectPayload = async (response: Response): Promise<{ ok: boolean; error?: string }> => {
    if (!response.ok) {
      return { ok: false, error: `Weibo publish HTTP ${response.status}` };
    }

    try {
      const payload = await response.clone().json() as Record<string, unknown>;
      return parseWeiboResponse(payload);
    } catch {
      // Non-JSON 2xx is considered success
    }

    return { ok: true };
  };

  const originalFetch = window.fetch.bind(window);
  window.fetch = async (...args: Parameters<typeof fetch>): Promise<Response> => {
    const url = typeof args[0] === 'string' ? args[0] : args[0] instanceof Request ? args[0].url : '';
    const matches = isWeiboPublishRequest(url);
    if (matches) markPending(url);

    try {
      const response = await originalFetch(...args);
      if (matches) {
        const result = await inspectPayload(response);
        markResult(result.ok, result.error);
      }
      return response;
    } catch (error) {
      if (matches) markResult(false, String(error));
      throw error;
    }
  };

  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function patchedOpen(
    this: XMLHttpRequest & { __contentSyncWeiboUrl__?: string },
    method: string,
    url: string | URL,
    async?: boolean,
    username?: string | null,
    password?: string | null,
  ): void {
    this.__contentSyncWeiboUrl__ = String(url);
    return originalOpen.call(this, method, url, async ?? true, username ?? null, password ?? null);
  };

  XMLHttpRequest.prototype.send = function patchedSend(
    this: XMLHttpRequest & { __contentSyncWeiboUrl__?: string },
    body?: Document | XMLHttpRequestBodyInit | null,
  ): void {
    const url = this.__contentSyncWeiboUrl__ ?? '';
    const matches = isWeiboPublishRequest(url);
    if (matches) markPending(url);

    this.addEventListener('loadend', () => {
      if (!matches) return;

      if (this.status < 200 || this.status >= 300) {
        markResult(false, `Weibo publish HTTP ${this.status}`);
        return;
      }

      try {
        const payload = JSON.parse(this.responseText) as Record<string, unknown>;
        const result = parseWeiboResponse(payload);
        markResult(result.ok, result.error);
        return;
      } catch {
        // Non-JSON 2xx is considered success
      }

      markResult(true);
    }, { once: true });

    return originalSend.call(this, body);
  };

  state.installed = true;
  win[key] = state;
  return true;
}

function mainWorldWaitForWeiboSubmitProbe(timeoutMs: number): Promise<{ status: 'success' | 'error' | 'no_signal'; error?: string }> {
  return new Promise((resolve) => {
    const key = '__contentSyncWeiboSubmitProbe__';
    const win = window as unknown as Window & {
      [key: string]: {
        status?: 'idle' | 'pending' | 'success' | 'error';
        error?: string;
      };
    };
    const start = Date.now();

    const poll = () => {
      const state = win[key];
      if (state?.status === 'success') {
        resolve({ status: 'success' });
        return;
      }

      if (state?.status === 'error') {
        resolve({ status: 'error', error: state.error });
        return;
      }

      if (Date.now() - start > timeoutMs) {
        resolve({ status: 'no_signal' });
        return;
      }

      setTimeout(poll, 20);
    };

    poll();
  });
}

function mainWorldPublishWeiboPost(text: string): Promise<{ ok: boolean; url?: string; error?: string }> {
  return new Promise(async (resolve) => {
    try {
      const xsrfMatch = document.cookie.match(/(?:^|;\s*)(?:XSRF-TOKEN|XSRF_TOKEN)=([^;]+)/);
      const xsrfToken = xsrfMatch?.[1] ? decodeURIComponent(xsrfMatch[1]) : undefined;
      const body = new URLSearchParams();
      body.set('text', text);

      const response = await fetch('/ajax/statuses/update', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'x-requested-with': 'XMLHttpRequest',
          ...(xsrfToken ? { 'x-xsrf-token': xsrfToken } : {}),
        },
        body: body.toString(),
      });

      if (!response.ok) {
        resolve({ ok: false, error: `Weibo internal publish HTTP ${response.status}` });
        return;
      }

      try {
        const payload = await response.json() as {
          ok?: number;
          msg?: string;
          error?: string;
          data?: { id?: string | number; mid?: string | number };
        };
        if (payload.ok === 0 || payload.error) {
          resolve({ ok: false, error: payload.msg || payload.error || 'Weibo internal publish rejected' });
          return;
        }
        const id = payload.data?.id ?? payload.data?.mid;
        resolve({
          ok: true,
          url: id ? `https://weibo.com/status/${id}` : undefined,
        });
        return;
      } catch {
        resolve({ ok: true });
        return;
      }
    } catch (error) {
      resolve({ ok: false, error: String(error) });
    }
  });
}

function mainWorldPublishBilibiliDynamic(
  text: string,
  imageDataUrls: readonly string[],
): Promise<{ ok: boolean; url?: string; error?: string }> {
  return new Promise(async (resolve) => {
    try {
      const csrf = document.cookie.match(/(?:^|;\s*)bili_jct=([^;]+)/)?.[1];
      if (!csrf) {
        resolve({ ok: false, error: 'Missing bili_jct csrf cookie' });
        return;
      }

      const dataUrlToFile = (dataUrl: string, filename: string): File => {
        const [header, data] = dataUrl.split(',');
        const mime = header.match(/:(.*?);/)?.[1] ?? 'application/octet-stream';
        const binary = atob(data);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        return new File([bytes], filename, { type: mime });
      };

      const getNav = async (): Promise<{ mid?: string | number }> => {
        const response = await fetch('https://api.bilibili.com/x/web-interface/nav', {
          credentials: 'include',
          cache: 'no-store',
        });
        const json = await response.json().catch(() => null);
        return json?.data ?? {};
      };

      const uploadImage = async (
        dataUrl: string,
        index: number,
      ): Promise<{ img_src: string; img_width: number; img_height: number; img_size: number }> => {
        const file = dataUrlToFile(dataUrl, `meloo-bilibili-${index}.png`);
        const form = new FormData();
        form.append('file_up', file);
        form.append('category', 'daily');
        form.append('csrf', csrf);

        const response = await fetch('https://api.bilibili.com/x/dynamic/feed/draw/upload_bfs', {
          method: 'POST',
          credentials: 'include',
          body: form,
        });

        const json = await response.json().catch(() => null);
        if (!json || json.code !== 0 || !json.data?.image_url) {
          throw new Error(json?.message || json?.msg || 'Image upload failed');
        }

        return {
          img_src: json.data.image_url,
          img_width: Number(json.data.image_width ?? 0),
          img_height: Number(json.data.image_height ?? 0),
          img_size: file.size / 1024,
        };
      };

      const nav = await getNav();
      const uploadId = nav.mid
        ? `${nav.mid}_${Math.floor(Date.now() / 1000)}_${Math.floor(Math.random() * 9000 + 1000)}`
        : undefined;

      const pics: Array<{ img_src: string; img_width: number; img_height: number; img_size: number }> = [];
      for (let i = 0; i < imageDataUrls.length; i += 1) {
        pics.push(await uploadImage(imageDataUrls[i], i));
      }

      const dynReq: Record<string, unknown> = {
        content: {
          contents: [{
            biz_id: '',
            raw_text: text ?? '',
            type: 1,
          }],
        },
        meta: {
          app_meta: {
            from: 'create.dynamic.web',
            mobi_app: 'web',
          },
        },
        scene: pics.length > 0 ? 2 : 1,
      };

      if (pics.length > 0) {
        dynReq.pics = pics;
        if (uploadId) dynReq.upload_id = uploadId;
      }

      const response = await fetch(`https://api.bilibili.com/x/dynamic/feed/create/dyn?csrf=${encodeURIComponent(csrf)}`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'content-type': 'application/json;charset=UTF-8',
        },
        body: JSON.stringify({ dyn_req: dynReq }),
      });

      const json = await response.json().catch(() => null);
      if (!json || json.code !== 0) {
        resolve({ ok: false, error: json?.message || json?.msg || 'Dynamic publish failed' });
        return;
      }

      const dynId = json.data?.dyn_id_str ?? json.data?.dyn_id;
      resolve({
        ok: true,
        url: dynId ? `https://t.bilibili.com/${dynId}` : 'https://t.bilibili.com/',
      });
    } catch (error) {
      resolve({ ok: false, error: String(error) });
    }
  });
}


/**
 * After clicking the submit button, wait for a real publish confirmation.
 *
 * Detection strategy (first match wins):
 *  1. successSelector element appears in DOM (platform-specific toast / banner)
 *  2. Page URL changes away from the publish URL (navigation to post / dashboard)
 *  3. Timeout → returns false (caller still marks success; we just couldn't confirm)
 *
 * Runs in MAIN world so it has direct access to window.location.
 */
function mainWorldWaitForSuccess(
  successSelector: string | null,
  publishUrl: string,
  contentSelector: string,
  submittedText: string,
  submitSelector: string,
  timeoutMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    let initialPathname: string;
    try {
      initialPathname = new URL(publishUrl).pathname;
    } catch {
      initialPathname = window.location.pathname;
    }

    const check = () => {
      // 1. Platform-specific success element
      if (successSelector && document.querySelector(successSelector)) {
        resolve(true);
        return;
      }

      // 2. URL navigated away from publish page (post published → redirected)
      try {
        const cur = window.location.pathname;
        if (
          cur !== initialPathname &&
          !window.location.href.includes('login') &&
          cur.length > 1
        ) {
          resolve(true);
          return;
        }
      } catch { /* cross-origin safety */ }

      // 3. Visible composer content cleared or no longer matches submitted text
      const contentCandidates = Array.from(document.querySelectorAll(contentSelector));
      const visibleContent = contentCandidates.find((candidate): candidate is HTMLElement => {
        if (!(candidate instanceof HTMLElement)) return false;
        const style = window.getComputedStyle(candidate);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
          return false;
        }
        const rect = candidate.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      });

      if (visibleContent) {
        const currentValue = visibleContent instanceof HTMLInputElement || visibleContent instanceof HTMLTextAreaElement
          ? visibleContent.value
          : (visibleContent.textContent ?? '');
        const normalizedCurrent = currentValue.trim();
        const normalizedSubmitted = submittedText.trim();

        if (!normalizedCurrent || (normalizedSubmitted && !normalizedCurrent.includes(normalizedSubmitted))) {
          resolve(true);
          return;
        }
      }

      // 4. Composer disappeared and there is no visible enabled submit button anymore.
      if (!visibleContent) {
        const visibleSubmit = Array.from(document.querySelectorAll(submitSelector)).find((candidate): candidate is HTMLElement => {
          if (!(candidate instanceof HTMLElement)) return false;
          const style = window.getComputedStyle(candidate);
          if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
            return false;
          }
          const rect = candidate.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return false;
          if (candidate instanceof HTMLButtonElement) {
            return !candidate.disabled && candidate.getAttribute('aria-disabled') !== 'true';
          }
          return true;
        });

        if (!visibleSubmit) {
          resolve(true);
          return;
        }
      }

      // 5. Timeout
      if (Date.now() - start > timeoutMs) {
        resolve(false);
        return;
      }

      setTimeout(check, 50);
    };

    // Give the submit action 150ms to fire before we start polling
    setTimeout(check, 150);
  });
}

function mainWorldActivateComposerByText(
  textHints: string[],
  successSelector: string,
  timeoutMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    const normalizedHints = textHints.map((hint) => hint.trim().toLowerCase()).filter(Boolean);

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const hasActivatedTarget = (): boolean => {
      return Array.from(document.querySelectorAll(successSelector)).some((candidate) => {
        if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
        if (candidate instanceof HTMLInputElement || candidate instanceof HTMLTextAreaElement) {
          return !candidate.disabled && !candidate.readOnly;
        }
        return true;
      });
    };

    const textOf = (el: HTMLElement): string => {
      return [
        el.innerText ?? '',
        el.textContent ?? '',
        el.getAttribute('aria-label') ?? '',
        el.getAttribute('placeholder') ?? '',
        el.getAttribute('data-placeholder') ?? '',
        el.getAttribute('title') ?? '',
      ]
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
    };

    const score = (el: HTMLElement): number => {
      const rect = el.getBoundingClientRect();
      const text = textOf(el);
      let value = rect.top + Math.abs(rect.left + rect.width / 2 - window.innerWidth / 2) * 0.1;
      if (rect.top > window.innerHeight * 0.68) value += 10_000;
      if (rect.width < 40 || rect.height < 20) value += 2_000;
      if (normalizedHints.some((hint) => text.includes(hint))) value -= 4_000;
      if (el.closest('aside, nav')) value += 4_000;
      return value;
    };

    const pickCandidate = (): HTMLElement | null => {
      const matches = Array.from(document.querySelectorAll('button, [role="button"], a, div, span, p, textarea, input'))
        .filter((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate))
        .filter((candidate) => normalizedHints.some((hint) => textOf(candidate).includes(hint)));

      if (matches.length === 0) return null;
      return matches.sort((left, right) => score(left) - score(right))[0] ?? null;
    };

    const click = (target: HTMLElement): void => {
      const clickable = target.closest('button, a, [role="button"], [tabindex], label') ?? target;
      clickable.focus();
      const rect = clickable.getBoundingClientRect();
      const clientX = rect.left + Math.min(Math.max(rect.width * 0.25, 12), Math.max(rect.width - 12, 12));
      const clientY = rect.top + Math.min(Math.max(rect.height * 0.5, 12), Math.max(rect.height - 12, 12));
      const eventInit = {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX,
        clientY,
        screenX: clientX,
        screenY: clientY,
      };
      clickable.dispatchEvent(new PointerEvent('pointerdown', { ...eventInit, pointerId: 1, pointerType: 'mouse' }));
      clickable.dispatchEvent(new MouseEvent('mousedown', { ...eventInit, button: 0 }));
      clickable.dispatchEvent(new PointerEvent('pointerup', { ...eventInit, pointerId: 1, pointerType: 'mouse' }));
      clickable.dispatchEvent(new MouseEvent('mouseup', { ...eventInit, button: 0 }));
      clickable.dispatchEvent(new MouseEvent('click', { ...eventInit, button: 0 }));
      clickable.click();
    };

    const tick = (): void => {
      if (hasActivatedTarget()) {
        resolve(true);
        return;
      }

      const candidate = pickCandidate();
      if (candidate) {
        click(candidate);
      }

      if (Date.now() - start > timeoutMs) {
        resolve(false);
        return;
      }

      setTimeout(tick, 120);
    };

    tick();
  });
}

function mainWorldClickWhenEnabled(
  selector: string,
  waitMs: number,
  anchorSelector?: string,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const findAnchor = (): HTMLElement | null => {
      if (!anchorSelector) return null;
      const candidates = Array.from(document.querySelectorAll(anchorSelector));
      return candidates.find((candidate): candidate is HTMLElement => {
        if (!(candidate instanceof HTMLElement)) return false;
        const style = window.getComputedStyle(candidate);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
          return false;
        }
        const rect = candidate.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      }) ?? null;
    };

    const normalizeClickable = (candidate: Element): HTMLElement | null => {
      const direct = candidate instanceof HTMLElement ? candidate : null;
      const clickable = direct?.closest('button, a, [role="button"], [tabindex]') as HTMLElement | null;
      const finalTarget = clickable ?? direct;
      if (!finalTarget || !isVisible(finalTarget)) return null;
      return finalTarget;
    };

    const isEnabledClickable = (candidate: Element): candidate is HTMLElement => {
      const clickable = normalizeClickable(candidate);
      if (!clickable) return false;
      if (clickable instanceof HTMLButtonElement || clickable instanceof HTMLInputElement) {
        return !clickable.disabled && clickable.getAttribute('aria-disabled') !== 'true';
      }
      return clickable.getAttribute('aria-disabled') !== 'true';
    };

    const scoreButton = (button: HTMLElement, anchor: HTMLElement | null): number => {
      const text = `${button.innerText} ${button.getAttribute('aria-label') ?? ''}`.toLowerCase();
      const actionLike = /(发送|发布|发帖|post|tweet|share|reply)/i.test(text);
      let score = actionLike ? -10_000 : 0;

      if (anchor) {
        const anchorRect = anchor.getBoundingClientRect();
        const buttonRect = button.getBoundingClientRect();
        const anchorX = anchorRect.left + anchorRect.width / 2;
        const anchorY = anchorRect.top + anchorRect.height / 2;
        const buttonX = buttonRect.left + buttonRect.width / 2;
        const buttonY = buttonRect.top + buttonRect.height / 2;
        score += Math.hypot(anchorX - buttonX, anchorY - buttonY);
      }

      return score;
    };

    const findEnabledButton = (): HTMLElement | null => {
      const candidates = Array.from(document.querySelectorAll(selector));
      const enabledButtons = candidates
        .map((candidate) => normalizeClickable(candidate))
        .filter((candidate): candidate is HTMLElement => !!candidate && isEnabledClickable(candidate));

      if (enabledButtons.length === 0) return null;

      const anchor = findAnchor();
      return enabledButtons
        .slice()
        .sort((left, right) => scoreButton(left, anchor) - scoreButton(right, anchor))[0] ?? null;
    };

    const triggerSubmitShortcut = (target: HTMLElement): boolean => {
      const shortcuts: KeyboardEventInit[] = [
        { key: 'Enter', code: 'Enter', keyCode: 13, ctrlKey: true, bubbles: true, cancelable: true },
        { key: 'Enter', code: 'Enter', keyCode: 13, metaKey: true, bubbles: true, cancelable: true },
      ];

      target.focus();
      for (const init of shortcuts) {
        target.dispatchEvent(new KeyboardEvent('keydown', init));
        target.dispatchEvent(new KeyboardEvent('keyup', init));
      }

      return true;
    };

    const poll = () => {
      const btn = findEnabledButton();
      if (btn) {
        console.log(`[Meloo:MAIN] Found enabled button "${selector}", clicking…`);
        doClick(btn);
        resolve(true);
        return;
      }
      if (Date.now() - start > waitMs) {
        console.warn(`[Meloo:MAIN] Button not found/enabled, trying submit shortcut`);
        const active = document.activeElement as HTMLElement | null;
        if (!active) {
          resolve(false);
          return;
        }
        const submitted = triggerSubmitShortcut(active);
        setTimeout(() => resolve(submitted), 50);
        return;
      }
      setTimeout(poll, 20);
    };

    const doClick = (btn: HTMLElement) => {
      const rectBeforeScroll = btn.getBoundingClientRect();
      const withinViewport =
        rectBeforeScroll.top >= 0 &&
        rectBeforeScroll.left >= 0 &&
        rectBeforeScroll.bottom <= window.innerHeight &&
        rectBeforeScroll.right <= window.innerWidth;
      if (!withinViewport) {
        btn.scrollIntoView({ block: 'center', behavior: 'instant' });
      }
      btn.focus();

      const rect = btn.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = {
        bubbles: true, cancelable: true, view: window,
        clientX: x, clientY: y, screenX: x, screenY: y,
      };
      const target = document.elementFromPoint(x, y) as HTMLElement | null;
      const clickTarget = target && btn.contains(target) ? target : btn;

      clickTarget.dispatchEvent(new MouseEvent('mouseenter', { ...shared }));
      clickTarget.dispatchEvent(new MouseEvent('mousemove', { ...shared }));

      // Full pointer → mouse → click sequence
      clickTarget.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      clickTarget.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      clickTarget.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      clickTarget.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      clickTarget.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      btn.click();
      
      // Fallback Keyboard activation for accessible buttons
      btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
      btn.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    };

    poll();
  });
}

function mainWorldOpenMetaComposeEntry(
  platform: 'facebook' | 'threads' | 'instagram',
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const normalizeClickable = (candidate: Element): HTMLElement | null => {
      const direct = candidate instanceof HTMLElement ? candidate : null;
      const clickable = direct?.closest('button, a, [role="button"], [tabindex]') as HTMLElement | null;
      const finalTarget = clickable ?? direct;
      if (!finalTarget || !isVisible(finalTarget)) return null;
      if (finalTarget.getAttribute('aria-disabled') === 'true') return null;
      if (finalTarget instanceof HTMLButtonElement && finalTarget.disabled) return null;
      return finalTarget;
    };

    const scoreCandidate = (el: HTMLElement): number => {
      const text = `${el.innerText} ${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('href') ?? ''}`.toLowerCase();
      const rect = el.getBoundingClientRect();
      let score = rect.top + rect.left * 0.25;

      if (platform === 'facebook') {
        if (/what's on your mind|分享你的新鲜事|建立貼文|创建帖子|create a post|写点什么|分享新鲜事/.test(text)) score -= 10_000;
        if (/post|發佈|发布/.test(text)) score += 1_000;
      } else if (platform === 'threads') {
        if (/what's new|有什么新鲜事|create|start a thread|新建串文|发帖|post/.test(text)) score -= 10_000;
        if (/what's new|有什么新鲜事/.test(text)) score -= 20_000;
        if (/^\+$/.test(text.trim())) score += 20_000;
      } else if (platform === 'instagram') {
        if (/new post|新帖子|create\/select|\/create\//.test(text)) score -= 10_000;
      }

      return score;
    };

    const selectorsByPlatform: Record<typeof platform, string[]> = {
      facebook: [
        '[aria-label*="What\'s on your mind"]',
        '[aria-label*="分享你的新鲜事"]',
        '[aria-label*="创建帖子"]',
        '[aria-label*="Create a post"]',
        '[aria-label*="建立貼文"]',
      ],
      threads: [
        '[aria-label*="What\'s new"]',
        '[aria-label*="有什么新鲜事"]',
        '[role="textbox"][aria-label*="What\'s new"]',
        '[role="textbox"][aria-label*="有什么新鲜事"]',
        '[aria-label="Create"]',
        '[aria-label="创建"]',
        '[data-testid="new-post-button"]',
        'a[href*="/intent/post"]',
      ],
      instagram: [
        'a[href="/create/select/"]',
        'a[href*="/create/"]',
        'button[aria-label="New post"]',
        'button[aria-label="新帖子"]',
        '[aria-label="New post"]',
        '[aria-label="新帖子"]',
        'svg[aria-label="New post"]',
        'svg[aria-label="新帖子"]',
      ],
    };

    const textPatternsByPlatform: Record<typeof platform, RegExp[]> = {
      facebook: [
        /what's on your mind/i,
        /分享你的新鲜事/i,
        /分享你的新鮮事/i,
        /create a post/i,
        /创建帖子/i,
        /建立貼文/i,
      ],
      threads: [
        /what's new/i,
        /有什么新鲜事/i,
        /新鲜事吗/i,
        /start a thread/i,
        /新建串文/i,
      ],
      instagram: [],
    };

    const clickTarget = (btn: HTMLElement) => {
      btn.scrollIntoView({ block: 'center', behavior: 'instant' });
      btn.focus();
      const rect = btn.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = {
        bubbles: true, cancelable: true, view: window,
        clientX: x, clientY: y, screenX: x, screenY: y,
      };
      btn.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      btn.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      btn.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      btn.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      btn.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      btn.click();
    };

    const poll = () => {
      const selectors = selectorsByPlatform[platform];
      const selectorCandidates = selectors
        .flatMap((selector) => Array.from(document.querySelectorAll(selector)))
        .map((candidate) => normalizeClickable(candidate))
        .filter((candidate): candidate is HTMLElement => !!candidate);

      const textPatterns = textPatternsByPlatform[platform];
      const textCandidates = textPatterns.length === 0
        ? []
        : Array.from(document.querySelectorAll('div, span, a, button'))
            .filter((candidate) => {
              if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
              const text = `${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''}`;
              return textPatterns.some((pattern) => pattern.test(text));
            })
            .map((candidate) => normalizeClickable(candidate))
            .filter((candidate): candidate is HTMLElement => !!candidate);

      const candidates = [...selectorCandidates, ...textCandidates];

      if (candidates.length > 0) {
        const best = candidates
          .slice()
          .sort((left, right) => scoreCandidate(left) - scoreCandidate(right))[0];
        if (best) {
          clickTarget(best);
          resolve(true);
          return;
        }
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }

      setTimeout(poll, 50);
    };

    poll();
  });
}

function mainWorldOpenInstagramCreateDialog(waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    let clickedAt = 0;

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const clickTarget = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      const topmost = document.elementFromPoint(x, y) as HTMLElement | null;
      const target = topmost && el.contains(topmost) ? topmost : el;
      target.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      target.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      target.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      target.click();
    };

    const pickAnchorChild = (anchor: HTMLAnchorElement): HTMLElement => {
      const preferred = Array.from(anchor.querySelectorAll('svg, span, div'))
        .find((candidate): candidate is HTMLElement => {
          if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
          const label = `${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''} ${candidate.querySelector('title')?.textContent ?? ''}`.toLowerCase();
          return /创建|create|新帖子|new post/.test(label);
        });
      return preferred ?? anchor;
    };

    const isReady = (): boolean => {
      const pickerButton = Array.from(document.querySelectorAll('button'))
        .find((el): el is HTMLButtonElement => el instanceof HTMLButtonElement && isVisible(el) && /select from computer|从电脑中选择/.test(el.innerText.toLowerCase()));
      if (pickerButton) return true;
      const text = document.body.innerText.toLowerCase();
      return /select from computer|from computer|从电脑中选择|drag photos and videos here|把照片和视频放到这里/.test(text);
    };

    const findCreateButton = (): HTMLElement | null => {
      const exactAnchor = Array.from(document.querySelectorAll('a[role="link"]'))
        .find((el): el is HTMLAnchorElement => {
          if (!(el instanceof HTMLAnchorElement) || !isVisible(el)) return false;
          const rect = el.getBoundingClientRect();
          if (rect.left > window.innerWidth * 0.35) return false;
          const label = `${el.innerText} ${el.getAttribute('aria-label') ?? ''}`.toLowerCase();
          const svgLabel = el.querySelector('svg')?.getAttribute('aria-label')?.toLowerCase() ?? '';
          const svgTitle = el.querySelector('svg title')?.textContent?.trim().toLowerCase() ?? '';
          return /创建|create/.test(label)
            || svgLabel === '新帖子'
            || svgLabel === 'new post'
            || svgLabel === 'create'
            || svgTitle === '新帖子'
            || svgTitle === 'new post'
            || svgTitle === 'create';
        });
      if (exactAnchor) return pickAnchorChild(exactAnchor);

      const iconNode = Array.from(document.querySelectorAll('a[role="link"] svg[aria-label="新帖子"], a[role="link"] svg[aria-label="New post"]'))
        .find((el) => el instanceof SVGElement);
      if (iconNode instanceof Element) {
        const clickable = iconNode.closest('a[role="link"], button, [role="button"], div[tabindex]') as HTMLElement | null;
        if (clickable && isVisible(clickable)) {
          return clickable instanceof HTMLAnchorElement ? pickAnchorChild(clickable) : clickable;
        }
      }

      const titledIconNode = Array.from(document.querySelectorAll('a[role="link"] svg title'))
        .find((el) => {
          const text = el.textContent?.trim().toLowerCase() ?? '';
          return text === '新帖子' || text === 'new post' || text === 'create';
        });
      if (titledIconNode instanceof Element) {
        const clickable = titledIconNode.closest('a[role="link"], button, [role="button"], div[tabindex]') as HTMLElement | null;
        if (clickable && isVisible(clickable)) {
          return clickable instanceof HTMLAnchorElement ? pickAnchorChild(clickable) : clickable;
        }
      }

      const exactText = Array.from(document.querySelectorAll('a[role="link"], button, [role="button"], div[tabindex]'))
        .find((el): el is HTMLElement => {
          if (!(el instanceof HTMLElement) || !isVisible(el)) return false;
          const label = `${el.innerText} ${el.getAttribute('aria-label') ?? ''}`.toLowerCase();
          const rect = el.getBoundingClientRect();
          return rect.left < window.innerWidth * 0.35 && /创建|create/.test(label);
        });
      if (exactText) {
        return exactText instanceof HTMLAnchorElement ? pickAnchorChild(exactText) : exactText;
      }

      return null;
    };

    const poll = () => {
      if (isReady()) {
        resolve(true);
        return;
      }

      const createButton = findCreateButton();
      if (createButton && Date.now() - clickedAt > 800) {
        clickedAt = Date.now();
        clickTarget(createButton);
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldClickInstagramSelectFromComputer(waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const clickTarget = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      const topmost = document.elementFromPoint(x, y) as HTMLElement | null;
      const target = topmost && el.contains(topmost) ? topmost : el;
      target.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      target.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      target.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      target.click();
    };

    const poll = () => {
      const picker = Array.from(document.querySelectorAll('button'))
        .find((el): el is HTMLButtonElement => el instanceof HTMLButtonElement && isVisible(el) && /select from computer|从电脑中选择/.test(el.innerText.toLowerCase()));
      if (picker) {
        clickTarget(picker);
        resolve(true);
        return;
      }
      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldAdvanceInstagramPostComposer(waitMs: number, contentSelector: string): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    let clickedAt = 0;

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const clickTarget = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      el.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      el.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      el.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      el.click();
    };

    const isCaptionReady = (): boolean =>
      Array.from(document.querySelectorAll(contentSelector)).some((el) => el instanceof HTMLElement && isVisible(el));

    const findNextButton = (): HTMLElement | null => {
      const candidates = Array.from(document.querySelectorAll('button, [role="button"], div[tabindex]'))
        .filter((el): el is HTMLElement => el instanceof HTMLElement && isVisible(el))
        .filter((el) => {
          const label = `${el.innerText} ${el.getAttribute('aria-label') ?? ''}`.toLowerCase();
          return /next|continue|下一步|继续/.test(label);
        });
      return candidates
        .slice()
        .sort((a, b) => {
          const ar = a.getBoundingClientRect();
          const br = b.getBoundingClientRect();
          return ar.top - br.top || br.left - ar.left;
        })[0] ?? null;
    };

    const poll = () => {
      if (isCaptionReady()) {
        resolve(true);
        return;
      }

      const nextButton = findNextButton();
      if (nextButton && Date.now() - clickedAt > 700) {
        clickedAt = Date.now();
        clickTarget(nextButton);
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 150);
    };

    poll();
  });
}

function mainWorldComposeAndSubmitWeibo(
  contentSelector: string,
  submitSelector: string,
  text: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const findComposer = (): HTMLTextAreaElement | null => {
      const candidates = Array.from(document.querySelectorAll(contentSelector));
      return candidates.find((candidate): candidate is HTMLTextAreaElement => {
        return candidate instanceof HTMLTextAreaElement && isVisible(candidate) && !candidate.disabled && !candidate.readOnly;
      }) ?? null;
    };

    const findNearestSubmit = (composer: HTMLTextAreaElement): HTMLButtonElement | null => {
      const containers: HTMLElement[] = [];
      let current: HTMLElement | null = composer;
      for (let depth = 0; current && depth < 6; depth += 1) {
        current = current.parentElement;
        if (current) containers.push(current);
      }

      for (const container of containers) {
        const localButtons = Array.from(container.querySelectorAll(submitSelector));
        const enabled = localButtons.find((candidate): candidate is HTMLButtonElement => {
          return candidate instanceof HTMLButtonElement
            && isVisible(candidate)
            && !candidate.disabled
            && candidate.getAttribute('aria-disabled') !== 'true';
        });
        if (enabled) return enabled;
      }

      const globalButtons = Array.from(document.querySelectorAll(submitSelector));
      return globalButtons.find((candidate): candidate is HTMLButtonElement => {
        return candidate instanceof HTMLButtonElement
          && isVisible(candidate)
          && !candidate.disabled
          && candidate.getAttribute('aria-disabled') !== 'true';
      }) ?? null;
    };

    const click = (btn: HTMLButtonElement) => {
      btn.scrollIntoView({ block: 'center', behavior: 'instant' });
      btn.focus();
      btn.click();
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, button: 0 }));
    };

    const poll = () => {
      const composer = findComposer();
      if (!composer) {
        if (Date.now() - start > waitMs) {
          resolve(false);
          return;
        }
        setTimeout(poll, 50);
        return;
      }

      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      if (setter) setter.call(composer, text);
      else composer.value = text;

      const tracker = (composer as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
      if (tracker) tracker.setValue('');

      composer.focus();
      composer.setSelectionRange(text.length, text.length);
      composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
      composer.dispatchEvent(new Event('change', { bubbles: true }));

      const waitForButton = () => {
        const button = findNearestSubmit(composer);
        if (button) {
          click(button);
          resolve(true);
          return;
        }
        if (Date.now() - start > waitMs) {
          composer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, ctrlKey: true, bubbles: true, cancelable: true }));
          composer.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, ctrlKey: true, bubbles: true, cancelable: true }));
          resolve(true);
          return;
        }
        setTimeout(waitForButton, 50);
      };

      setTimeout(waitForButton, 120);
    };

    poll();
  });
}

function mainWorldComposeAndSubmitTwitter(
  contentSelector: string,
  submitSelector: string,
  text: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const findComposer = (): HTMLElement | null => {
      const candidates = Array.from(document.querySelectorAll(contentSelector));
      return candidates.find((candidate): candidate is HTMLElement => {
        return candidate instanceof HTMLElement
          && isVisible(candidate)
          && (candidate.getAttribute('role') === 'textbox' || candidate.getAttribute('contenteditable') === 'true');
      }) ?? null;
    };

    const findNearestSubmit = (composer: HTMLElement): HTMLButtonElement | null => {
      const candidates = Array.from(document.querySelectorAll(submitSelector));
      const enabled = candidates.filter((candidate): candidate is HTMLButtonElement => {
        return candidate instanceof HTMLButtonElement
          && isVisible(candidate)
          && !candidate.disabled
          && candidate.getAttribute('aria-disabled') !== 'true';
      });
      if (enabled.length === 0) return null;

      const composerRect = composer.getBoundingClientRect();
      const composerX = composerRect.left + composerRect.width / 2;
      const composerY = composerRect.top + composerRect.height / 2;
      return enabled
        .slice()
        .sort((left, right) => {
          const leftRect = left.getBoundingClientRect();
          const rightRect = right.getBoundingClientRect();
          const leftDist = Math.hypot((leftRect.left + leftRect.width / 2) - composerX, (leftRect.top + leftRect.height / 2) - composerY);
          const rightDist = Math.hypot((rightRect.left + rightRect.width / 2) - composerX, (rightRect.top + rightRect.height / 2) - composerY);
          return leftDist - rightDist;
        })[0] ?? null;
    };

    const click = (btn: HTMLButtonElement) => {
      btn.scrollIntoView({ block: 'center', behavior: 'instant' });
      btn.focus();
      btn.click();
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, button: 0 }));
    };

    const fillComposer = (composer: HTMLElement) => {
      composer.focus();
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(composer);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      if (document.execCommand('insertText', false, text)) {
        return;
      }

      composer.textContent = text;
      composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
    };

    const poll = () => {
      const composer = findComposer();
      if (!composer) {
        if (Date.now() - start > waitMs) {
          resolve(false);
          return;
        }
        setTimeout(poll, 50);
        return;
      }

      fillComposer(composer);

      const waitForButton = () => {
        const button = findNearestSubmit(composer);
        if (button) {
          click(button);
          resolve(true);
          return;
        }
        if (Date.now() - start > waitMs) {
          composer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, metaKey: true, bubbles: true, cancelable: true }));
          composer.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, metaKey: true, bubbles: true, cancelable: true }));
          composer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, ctrlKey: true, bubbles: true, cancelable: true }));
          composer.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, ctrlKey: true, bubbles: true, cancelable: true }));
          resolve(true);
          return;
        }
        setTimeout(waitForButton, 50);
      };

      setTimeout(waitForButton, 120);
    };

    poll();
  });
}

function mainWorldComposeAndSubmitContentEditablePost(
  contentSelector: string,
  submitSelector: string,
  text: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const findComposer = (): HTMLElement | null => {
      const candidates = Array.from(document.querySelectorAll(contentSelector));
      return candidates.find((candidate): candidate is HTMLElement => {
        return candidate instanceof HTMLElement
          && isVisible(candidate)
          && (candidate.getAttribute('role') === 'textbox' || candidate.getAttribute('contenteditable') === 'true');
      }) ?? null;
    };

    const click = (btn: HTMLButtonElement) => {
      btn.scrollIntoView({ block: 'center', behavior: 'instant' });
      btn.focus();
      btn.click();
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, button: 0 }));
    };

    const fillComposer = (composer: HTMLElement) => {
      composer.focus();
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(composer);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      if (!document.execCommand('insertText', false, text)) {
        composer.textContent = text;
      }

      composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
    };

    const findNearestSubmit = (composer: HTMLElement): HTMLButtonElement | null => {
      const candidates = Array.from(document.querySelectorAll(submitSelector));
      const enabled = candidates.filter((candidate): candidate is HTMLButtonElement => {
        return candidate instanceof HTMLButtonElement
          && isVisible(candidate)
          && !candidate.disabled
          && candidate.getAttribute('aria-disabled') !== 'true';
      });
      if (enabled.length === 0) return null;

      const composerRect = composer.getBoundingClientRect();
      const composerX = composerRect.left + composerRect.width / 2;
      const composerY = composerRect.top + composerRect.height / 2;
      return enabled
        .slice()
        .sort((left, right) => {
          const leftRect = left.getBoundingClientRect();
          const rightRect = right.getBoundingClientRect();
          const leftDist = Math.hypot((leftRect.left + leftRect.width / 2) - composerX, (leftRect.top + leftRect.height / 2) - composerY);
          const rightDist = Math.hypot((rightRect.left + rightRect.width / 2) - composerX, (rightRect.top + rightRect.height / 2) - composerY);
          return leftDist - rightDist;
        })[0] ?? null;
    };

    const poll = () => {
      const composer = findComposer();
      if (!composer) {
        if (Date.now() - start > waitMs) {
          resolve(false);
          return;
        }
        setTimeout(poll, 50);
        return;
      }

      fillComposer(composer);

      const waitForButton = () => {
        const button = findNearestSubmit(composer);
        if (button) {
          click(button);
          resolve(true);
          return;
        }
        if (Date.now() - start > waitMs) {
          composer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, ctrlKey: true, bubbles: true, cancelable: true }));
          composer.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, ctrlKey: true, bubbles: true, cancelable: true }));
          composer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, metaKey: true, bubbles: true, cancelable: true }));
          composer.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, metaKey: true, bubbles: true, cancelable: true }));
          resolve(true);
          return;
        }
        setTimeout(waitForButton, 50);
      };

      setTimeout(waitForButton, 120);
    };

    poll();
  });
}

function mainWorldOpenAndFillThreadsInlinePost(
  text: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const findInlineComposer = (): HTMLElement | null => {
      const candidates = Array.from(document.querySelectorAll('div[role="textbox"], div[contenteditable="true"]'));
      return candidates.find((candidate): candidate is HTMLElement => {
        if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
        const label = `${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''}`.toLowerCase();
        const rect = candidate.getBoundingClientRect();
        return rect.top < window.innerHeight * 0.35
          && rect.width > 280
          && /what's new|有什么新鲜事/.test(label);
      }) ?? null;
    };

    const findInlineEntry = (): HTMLElement | null => {
      const candidates = Array.from(document.querySelectorAll('div, span, button, a'));
      return candidates.find((candidate): candidate is HTMLElement => {
        if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
        const label = `${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''}`.toLowerCase();
        const rect = candidate.getBoundingClientRect();
        return rect.top < window.innerHeight * 0.35
          && rect.width > 280
          && /what's new|有什么新鲜事/.test(label);
      }) ?? null;
    };

    const click = (target: HTMLElement) => {
      const clickable = target.closest('button, a, [role="button"], [tabindex]') as HTMLElement | null ?? target;
      clickable.scrollIntoView({ block: 'center', behavior: 'instant' });
      clickable.focus();
      clickable.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, button: 0 }));
      clickable.click();
    };

    const fillComposer = (composer: HTMLElement) => {
      composer.focus();
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(composer);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      if (!document.execCommand('insertText', false, text)) {
        composer.textContent = text;
      }

      composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
    };

    let entryClicked = false;

    const poll = () => {
      const composer = findInlineComposer();
      if (composer) {
        console.log('[Meloo:Threads] inline composer found');
        fillComposer(composer);
        resolve(true);
        return;
      }
      if (!entryClicked) {
        const entry = findInlineEntry();
        if (entry) {
          console.log('[Meloo:Threads] clicking inline entry');
          click(entry);
          entryClicked = true;
        }
      } else {
        const active = document.activeElement;
        if (active instanceof HTMLElement && isVisible(active) && (active.getAttribute('role') === 'textbox' || active.getAttribute('contenteditable') === 'true')) {
          console.log('[Meloo:Threads] filling active element fallback');
          fillComposer(active);
          resolve(true);
          return;
        }
      }
      if (Date.now() - start > waitMs) {
        console.warn('[Meloo:Threads] inline fill timeout');
        resolve(false);
        return;
      }
      setTimeout(poll, 50);
    };

    poll();
  });
}

function mainWorldComposeAndSubmitThreadsInlinePost(
  text: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const findInlineComposer = (): HTMLElement | null => {
      const candidates = Array.from(document.querySelectorAll('div[role="textbox"], div[contenteditable="true"]'));
      return candidates.find((candidate): candidate is HTMLElement => {
        if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
        const label = `${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''}`.toLowerCase();
        const rect = candidate.getBoundingClientRect();
        return rect.top < window.innerHeight * 0.35
          && rect.width > 280
          && /what's new|有什么新鲜事/.test(label);
      }) ?? null;
    };

    const findInlineEntry = (): HTMLElement | null => {
      const candidates = Array.from(document.querySelectorAll('div, span, button, a'));
      return candidates.find((candidate): candidate is HTMLElement => {
        if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
        const label = `${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''}`.toLowerCase();
        const rect = candidate.getBoundingClientRect();
        return rect.top < window.innerHeight * 0.35
          && rect.width > 280
          && /what's new|有什么新鲜事/.test(label);
      }) ?? null;
    };

    const fillComposer = (composer: HTMLElement) => {
      composer.focus();
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(composer);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      if (!document.execCommand('insertText', false, text)) {
        composer.textContent = text;
      }

      composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
    };

    const findPublishButton = (composer: HTMLElement): HTMLElement | null => {
      const candidates = Array.from(document.querySelectorAll('button, [role="button"]'));
      const enabled = candidates.filter((candidate): candidate is HTMLElement => {
        if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
        if (candidate.getAttribute('aria-disabled') === 'true') return false;
        const textContent = `${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''}`.toLowerCase();
        return /post|发布/.test(textContent);
      });

      const composerRect = composer.getBoundingClientRect();
      return enabled
        .slice()
        .sort((left, right) => {
          const leftRect = left.getBoundingClientRect();
          const rightRect = right.getBoundingClientRect();
          const leftDist = Math.hypot((leftRect.left + leftRect.width / 2) - (composerRect.left + composerRect.width / 2), (leftRect.top + leftRect.height / 2) - (composerRect.top + composerRect.height / 2));
          const rightDist = Math.hypot((rightRect.left + rightRect.width / 2) - (composerRect.left + composerRect.width / 2), (rightRect.top + rightRect.height / 2) - (composerRect.top + composerRect.height / 2));
          return leftDist - rightDist;
        })[0] ?? null;
    };

    const click = (target: HTMLElement) => {
      const clickable = target.closest('button, a, [role="button"], [tabindex]') as HTMLElement | null ?? target;
      clickable.scrollIntoView({ block: 'center', behavior: 'instant' });
      clickable.focus();
      clickable.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, button: 0 }));
      clickable.click();
    };

    let entryClicked = false;

    const poll = () => {
      const composer = findInlineComposer();
      if (!composer) {
        if (!entryClicked) {
          const entry = findInlineEntry();
          if (entry) {
            console.log('[Meloo:Threads] clicking inline entry before submit');
            click(entry);
            entryClicked = true;
          }
        } else {
          const active = document.activeElement;
          if (active instanceof HTMLElement && isVisible(active) && (active.getAttribute('role') === 'textbox' || active.getAttribute('contenteditable') === 'true')) {
            console.log('[Meloo:Threads] using active element fallback before submit');
            fillComposer(active);
            const publishButton = findPublishButton(active);
            if (publishButton) {
              click(publishButton);
              resolve(true);
              return;
            }
          }
        }
        if (Date.now() - start > waitMs) {
          console.warn('[Meloo:Threads] inline submit timeout');
          resolve(false);
          return;
        }
        setTimeout(poll, 50);
        return;
      }

      fillComposer(composer);

      const waitForPublish = () => {
        const publishButton = findPublishButton(composer);
        if (publishButton) {
          click(publishButton);
          resolve(true);
          return;
        }
        if (Date.now() - start > waitMs) {
          resolve(false);
          return;
        }
        setTimeout(waitForPublish, 50);
      };

      setTimeout(waitForPublish, 120);
    };

    poll();
  });
}

function mainWorldSubmitThreadsIntentPost(
  text: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const findComposer = (): HTMLElement | null => {
      const candidates = Array.from(document.querySelectorAll('div[role="textbox"], div[contenteditable="true"]'));
      return candidates.find((candidate): candidate is HTMLElement => {
        if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
        const rect = candidate.getBoundingClientRect();
        return rect.width > 280;
      }) ?? null;
    };

    const fillComposer = (composer: HTMLElement) => {
      const currentText = composer.innerText?.trim() ?? '';
      if (currentText === text.trim()) return;

      composer.focus();
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(composer);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      if (!document.execCommand('insertText', false, text)) {
        composer.textContent = text;
      }

      composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
    };

    const findPublishButton = (composer: HTMLElement): HTMLElement | null => {
      const candidates = Array.from(document.querySelectorAll('button, [role="button"]'));
      const enabled = candidates.filter((candidate): candidate is HTMLElement => {
        if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
        if (candidate.getAttribute('aria-disabled') === 'true') return false;
        const textContent = `${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''}`.toLowerCase();
        return /post|发布/.test(textContent);
      });

      const composerRect = composer.getBoundingClientRect();
      return enabled
        .slice()
        .sort((left, right) => {
          const leftRect = left.getBoundingClientRect();
          const rightRect = right.getBoundingClientRect();
          const leftDist = Math.hypot((leftRect.left + leftRect.width / 2) - (composerRect.left + composerRect.width / 2), (leftRect.top + leftRect.height / 2) - (composerRect.top + composerRect.height / 2));
          const rightDist = Math.hypot((rightRect.left + rightRect.width / 2) - (composerRect.left + composerRect.width / 2), (rightRect.top + rightRect.height / 2) - (composerRect.top + composerRect.height / 2));
          return leftDist - rightDist;
        })[0] ?? null;
    };

    const click = (target: HTMLElement) => {
      const clickable = target.closest('button, a, [role="button"], [tabindex]') as HTMLElement | null ?? target;
      clickable.scrollIntoView({ block: 'center', behavior: 'instant' });
      clickable.focus();
      clickable.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, view: window, pointerId: 1, pointerType: 'mouse' }));
      clickable.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window, button: 0 }));
      clickable.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, view: window, pointerId: 1, pointerType: 'mouse' }));
      clickable.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window, button: 0 }));
      clickable.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, button: 0 }));
      clickable.click();
    };

    const poll = () => {
      const composer = findComposer();
      if (!composer) {
        if (Date.now() - start > waitMs) {
          resolve(false);
          return;
        }
        setTimeout(poll, 50);
        return;
      }

      fillComposer(composer);

      const waitForButton = () => {
        const publishButton = findPublishButton(composer);
        if (publishButton) {
          click(publishButton);
          resolve(true);
          return;
        }
        if (Date.now() - start > waitMs) {
          resolve(false);
          return;
        }
        setTimeout(waitForButton, 50);
      };

      setTimeout(waitForButton, 120);
    };

    poll();
  });
}

function mainWorldOpenAndFillFacebookComposer(
  text: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const findTopEntry = (): HTMLElement | null => {
      const exactSpan = Array.from(document.querySelectorAll('div[role="button"][tabindex="0"] span'))
        .find((candidate): candidate is HTMLElement => {
          if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
          const label = `${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''}`.toLowerCase();
          return /what's on your mind|分享你的新鲜事|分享你的新鮮事/.test(label);
        });
      if (exactSpan) {
        const clickable = exactSpan.closest('div[role="button"][tabindex="0"]') as HTMLElement | null;
        if (clickable && isVisible(clickable)) return clickable;
      }

      const exact = Array.from(document.querySelectorAll('div[role="button"][tabindex="0"]'))
        .find((candidate): candidate is HTMLElement => {
          if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
          const label = `${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''}`.toLowerCase();
          return /what's on your mind|分享你的新鲜事|分享你的新鮮事/.test(label);
        });
      if (exact) return exact;

      const candidates = Array.from(document.querySelectorAll('div, span, button, a'))
        .filter((candidate): candidate is HTMLElement => {
          if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
          const label = `${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''}`.toLowerCase();
          const rect = candidate.getBoundingClientRect();
          return rect.top < window.innerHeight * 0.35
            && rect.width > 280
            && /what's on your mind|分享你的新鲜事|分享你的新鮮事|create a post|创建帖子|建立貼文/.test(label);
        });

      return candidates
        .slice()
        .sort((left, right) => {
          const leftRect = left.getBoundingClientRect();
          const rightRect = right.getBoundingClientRect();
          const leftCenterBias = Math.abs((leftRect.left + leftRect.width / 2) - window.innerWidth * 0.5);
          const rightCenterBias = Math.abs((rightRect.left + rightRect.width / 2) - window.innerWidth * 0.5);
          const leftScore = leftRect.top * 10 - leftRect.width + leftCenterBias;
          const rightScore = rightRect.top * 10 - rightRect.width + rightCenterBias;
          return leftScore - rightScore;
        })[0] ?? null;
    };

    const performClick = (clickable: HTMLElement) => {
      clickable.scrollIntoView({ block: 'center', behavior: 'instant' });
      clickable.focus();
      const rect = clickable.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      const topmost = document.elementFromPoint(x, y) as HTMLElement | null;
      const target = topmost && clickable.contains(topmost) ? topmost : clickable;
      target.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      target.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      target.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      target.click();
    };

    const click = (target: HTMLElement) => {
      const clickable = target.closest('div[role="button"], button, [role="button"], a') as HTMLElement | null ?? target;
      performClick(clickable);
    };

    const findDialogComposer = (): HTMLElement | null => {
      const exact = Array.from(document.querySelectorAll(
        'div[data-lexical-editor="true"][role="textbox"][contenteditable="true"], div[role="textbox"][contenteditable="true"], div[contenteditable="true"][aria-placeholder]',
      )).find((candidate): candidate is HTMLElement => {
        if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
        const placeholder = `${candidate.getAttribute('aria-placeholder') ?? ''}`.toLowerCase();
        return /what's on your mind|分享你的新鲜事|分享你的新鮮事/.test(placeholder)
          || candidate.getAttribute('data-lexical-editor') === 'true';
      });
      if (exact) return exact;

      const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(isVisible);
      for (const dialog of dialogs) {
        const lexical = dialog.querySelector('div[data-lexical-editor="true"][role="textbox"][contenteditable="true"]');
        if (lexical instanceof HTMLElement && isVisible(lexical)) return lexical;
        const composer = Array.from(dialog.querySelectorAll('div[role="textbox"], div[contenteditable="true"]')).find((candidate): candidate is HTMLElement => {
          return candidate instanceof HTMLElement && isVisible(candidate);
        });
        if (composer) return composer;
      }

      return Array.from(document.querySelectorAll('div[role="textbox"], div[contenteditable="true"]'))
        .find((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate)) ?? null;
    };

    const fillComposer = (composer: HTMLElement) => {
      composer.focus();
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(composer);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      if (!document.execCommand('insertText', false, text)) {
        composer.textContent = text;
      }

      composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
    };

    let clickedEntry = false;

    const poll = () => {
      const composer = findDialogComposer();
      if (composer) {
        console.log('[Meloo:Facebook] dialog composer found');
        fillComposer(composer);
        resolve(true);
        return;
      }

      const active = document.activeElement;
      if (clickedEntry && active instanceof HTMLElement && isVisible(active) && (active.getAttribute('role') === 'textbox' || active.getAttribute('contenteditable') === 'true')) {
        console.log('[Meloo:Facebook] active element fallback');
        fillComposer(active);
        resolve(true);
        return;
      }

      if (!clickedEntry) {
        const topEntry = findTopEntry();
        console.log('[Meloo:Facebook] entry candidates', {
          top: topEntry ? {
            text: topEntry.innerText?.slice(0, 80),
            aria: topEntry.getAttribute('aria-label'),
          } : null,
        });
        const entry = topEntry;
        if (entry) {
          console.log('[Meloo:Facebook] clicking entry', entry.innerText?.slice(0, 80), entry.getAttribute('aria-label'));
          click(entry);
          clickedEntry = true;
        }
      }

      if (Date.now() - start > waitMs) {
        console.warn('[Meloo:Facebook] composer open timeout');
        resolve(false);
        return;
      }

      setTimeout(poll, 50);
    };

    poll();
  });
}

function mainWorldComposeAndSubmitFacebookPost(
  text: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const isClickable = (el: HTMLElement): boolean => {
      if (el.getAttribute('aria-disabled') === 'true') return false;
      if (el instanceof HTMLButtonElement && el.disabled) return false;
      return true;
    };

    const findClickableAncestor = (target: HTMLElement): HTMLElement | null => {
      const chain: HTMLElement[] = [];
      let current: HTMLElement | null = target;
      for (let depth = 0; current && depth < 8; depth += 1) {
        if (isVisible(current) && isClickable(current)) {
          chain.push(current);
        }
        current = current.parentElement;
      }
      return chain[0] ?? null;
    };

    const findTopEntry = (): HTMLElement | null => {
      const exact = Array.from(document.querySelectorAll('div[role="button"][tabindex="0"]'))
        .find((candidate): candidate is HTMLElement => {
          if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
          const label = `${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''}`.toLowerCase();
          return /what's on your mind|分享你的新鲜事|分享你的新鮮事/.test(label);
        });
      if (exact) return exact;

      const candidates = Array.from(document.querySelectorAll('div, span, button, a'))
        .filter((candidate): candidate is HTMLElement => {
          if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
          const label = `${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''}`.toLowerCase();
          const rect = candidate.getBoundingClientRect();
          return rect.top < window.innerHeight * 0.35
            && rect.width > 280
            && /what's on your mind|分享你的新鲜事|分享你的新鮮事|create a post|创建帖子|建立貼文/.test(label);
        });

      return candidates
        .slice()
        .sort((left, right) => {
          const leftRect = left.getBoundingClientRect();
          const rightRect = right.getBoundingClientRect();
          const leftCenterBias = Math.abs((leftRect.left + leftRect.width / 2) - window.innerWidth * 0.5);
          const rightCenterBias = Math.abs((rightRect.left + rightRect.width / 2) - window.innerWidth * 0.5);
          const leftScore = leftRect.top * 10 - leftRect.width + leftCenterBias;
          const rightScore = rightRect.top * 10 - rightRect.width + rightCenterBias;
          return leftScore - rightScore;
        })[0] ?? null;
    };

    const performClick = (clickable: HTMLElement) => {
      clickable.scrollIntoView({ block: 'center', behavior: 'instant' });
      clickable.focus();
      const rect = clickable.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      const topmost = document.elementFromPoint(x, y) as HTMLElement | null;
      const target = topmost && clickable.contains(topmost) ? topmost : clickable;
      target.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      target.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      target.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      target.click();
    };

    const click = (target: HTMLElement) => {
      const clickable = findClickableAncestor(target) ?? target;
      performClick(clickable);
    };

    const findDialogComposer = (): HTMLElement | null => {
      const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(isVisible);
      for (const dialog of dialogs) {
        const lexical = dialog.querySelector('div[data-lexical-editor="true"][role="textbox"][contenteditable="true"]');
        if (lexical instanceof HTMLElement && isVisible(lexical)) return lexical;
        const composer = Array.from(dialog.querySelectorAll('div[role="textbox"], div[contenteditable="true"]')).find((candidate): candidate is HTMLElement => {
          return candidate instanceof HTMLElement && isVisible(candidate);
        });
        if (composer) return composer;
      }
      return null;
    };

    const fillComposer = (composer: HTMLElement) => {
      composer.focus();
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(composer);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      if (!document.execCommand('insertText', false, text)) {
        composer.textContent = text;
      }

      composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
    };

    const findPostButton = (): HTMLElement | null => {
      const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(isVisible);
      for (const dialog of dialogs) {
        const button = Array.from(dialog.querySelectorAll('button, [role="button"]')).find((candidate): candidate is HTMLElement => {
          if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
          if (candidate.getAttribute('aria-disabled') === 'true') return false;
          const label = `${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''}`.toLowerCase();
          return /post|发布|發佈|发帖/.test(label);
        });
        if (button) return button;
      }
      return null;
    };

    let clickedEntry = false;

    const poll = () => {
      const composer = findDialogComposer();
      if (composer) {
        console.log('[Meloo:Facebook] submit dialog composer found');
        fillComposer(composer);

        const waitForButton = () => {
          const button = findPostButton();
          if (button) {
            click(button);
            resolve(true);
            return;
          }
          if (Date.now() - start > waitMs) {
            resolve(false);
            return;
          }
          setTimeout(waitForButton, 50);
        };

        setTimeout(waitForButton, 120);
        return;
      }

      const active = document.activeElement;
      if (clickedEntry && active instanceof HTMLElement && isVisible(active) && (active.getAttribute('role') === 'textbox' || active.getAttribute('contenteditable') === 'true')) {
        console.log('[Meloo:Facebook] submit active element fallback');
        fillComposer(active);

        const waitForButton = () => {
          const button = findPostButton();
          if (button) {
            click(button);
            resolve(true);
            return;
          }
          if (Date.now() - start > waitMs) {
            resolve(false);
            return;
          }
          setTimeout(waitForButton, 50);
        };

        setTimeout(waitForButton, 120);
        return;
      }

      if (!clickedEntry) {
        const topEntry = findTopEntry();
        console.log('[Meloo:Facebook] submit entry candidates', {
          top: topEntry ? {
            text: topEntry.innerText?.slice(0, 80),
            aria: topEntry.getAttribute('aria-label'),
          } : null,
        });
        const entry = topEntry;
        if (entry) {
          console.log('[Meloo:Facebook] clicking submit entry', entry.innerText?.slice(0, 80), entry.getAttribute('aria-label'));
          click(entry);
          clickedEntry = true;
        }
      }

      if (Date.now() - start > waitMs) {
        console.warn('[Meloo:Facebook] submit composer timeout');
        resolve(false);
        return;
      }

      setTimeout(poll, 50);
    };

    poll();
  });
}

function mainWorldOpenAndFillJikeComposer(
  text: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    let clickedEntry = false;

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const isEditableComposer = (candidate: Element | null): candidate is HTMLElement => {
      if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
      const rect = candidate.getBoundingClientRect();
      if (rect.top > window.innerHeight * 0.45 || rect.width < 240 || rect.height < 20) return false;
      if (candidate instanceof HTMLTextAreaElement || candidate instanceof HTMLInputElement) {
        return !candidate.disabled && !candidate.readOnly;
      }
      return candidate.getAttribute('role') === 'textbox' || candidate.getAttribute('contenteditable') === 'true';
    };

    const findComposer = (): HTMLElement | null => {
      const active = document.activeElement;
      if (isEditableComposer(active)) return active;

      const candidates = Array.from(document.querySelectorAll('textarea, input[type="text"], div[role="textbox"], div[contenteditable="true"]'));
      return candidates
        .filter(isEditableComposer)
        .sort((left, right) => {
          const leftRect = left.getBoundingClientRect();
          const rightRect = right.getBoundingClientRect();
          const leftScore = leftRect.top + Math.abs(leftRect.left - window.innerWidth * 0.45) * 0.2;
          const rightScore = rightRect.top + Math.abs(rightRect.left - window.innerWidth * 0.45) * 0.2;
          return leftScore - rightScore;
        })[0] ?? null;
    };

    const entryLabelPattern = /分享你的想法|分享想法|说点什么|发布想法|发个想法|share your thoughts|share something/i;

    const findEntry = (): HTMLElement | null => {
      const candidates = Array.from(document.querySelectorAll('div, span, button, a, p'));
      return candidates
        .filter((candidate): candidate is HTMLElement => {
          if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
          const rect = candidate.getBoundingClientRect();
          if (rect.top > window.innerHeight * 0.32 || rect.width < 320 || rect.height < 28) return false;
          const label = `${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''} ${candidate.getAttribute('placeholder') ?? ''}`;
          return entryLabelPattern.test(label);
        })
        .sort((left, right) => {
          const leftRect = left.getBoundingClientRect();
          const rightRect = right.getBoundingClientRect();
          const leftScore = leftRect.top - leftRect.width * 0.001;
          const rightScore = rightRect.top - rightRect.width * 0.001;
          return leftScore - rightScore;
        })[0] ?? null;
    };

    const dispatchClick = (target: HTMLElement) => {
      const clickable = target.closest('button, a, [role="button"], [tabindex], label') as HTMLElement | null ?? target;
      clickable.scrollIntoView({ block: 'center', behavior: 'instant' });
      clickable.focus();
      const rect = clickable.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      clickable.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      clickable.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      clickable.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      clickable.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      clickable.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      clickable.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, view: window, pointerId: 1, pointerType: 'mouse' }));
      clickable.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, view: window, pointerId: 1, pointerType: 'mouse' }));
      clickable.click();
    };

    const fillComposer = (composer: HTMLElement) => {
      composer.focus();
      if (composer instanceof HTMLTextAreaElement || composer instanceof HTMLInputElement) {
        const proto = composer instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(composer, text);
        else composer.value = text;
        const tracker = (composer as unknown as { _valueTracker?: { setValue: (value: string) => void } })._valueTracker;
        if (tracker) tracker.setValue('');
        composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
        composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
        composer.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
        composer.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }

      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(composer);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      if (document.execCommand('insertText', false, text)) {
        composer.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
        return;
      }
      composer.textContent = text;
      composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
    };

    const poll = () => {
      const composer = clickedEntry ? findComposer() : null;
      if (composer) {
        fillComposer(composer);
        resolve(true);
        return;
      }

      if (!clickedEntry) {
        const entry = findEntry();
        if (entry) {
          dispatchClick(entry);
          clickedEntry = true;
        }
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }

      setTimeout(poll, 50);
    };

    poll();
  });
}

function mainWorldComposeAndSubmitJikePost(
  text: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    let clickedEntry = false;

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const isEditableComposer = (candidate: Element | null): candidate is HTMLElement => {
      if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
      const rect = candidate.getBoundingClientRect();
      if (rect.top > window.innerHeight * 0.45 || rect.width < 240 || rect.height < 20) return false;
      if (candidate instanceof HTMLTextAreaElement || candidate instanceof HTMLInputElement) {
        return !candidate.disabled && !candidate.readOnly;
      }
      return candidate.getAttribute('role') === 'textbox' || candidate.getAttribute('contenteditable') === 'true';
    };

    const findComposer = (): HTMLElement | null => {
      const active = document.activeElement;
      if (isEditableComposer(active)) return active;

      const candidates = Array.from(document.querySelectorAll('textarea, input[type="text"], div[role="textbox"], div[contenteditable="true"]'));
      return candidates
        .filter(isEditableComposer)
        .sort((left, right) => {
          const leftRect = left.getBoundingClientRect();
          const rightRect = right.getBoundingClientRect();
          const leftScore = leftRect.top + Math.abs(leftRect.left - window.innerWidth * 0.45) * 0.2;
          const rightScore = rightRect.top + Math.abs(rightRect.left - window.innerWidth * 0.45) * 0.2;
          return leftScore - rightScore;
        })[0] ?? null;
    };

    const entryLabelPattern = /分享你的想法|分享想法|说点什么|发布想法|发个想法|share your thoughts|share something/i;

    const findEntry = (): HTMLElement | null => {
      const candidates = Array.from(document.querySelectorAll('div, span, button, a, p'));
      return candidates
        .filter((candidate): candidate is HTMLElement => {
          if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
          const rect = candidate.getBoundingClientRect();
          if (rect.top > window.innerHeight * 0.32 || rect.width < 320 || rect.height < 28) return false;
          const label = `${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''} ${candidate.getAttribute('placeholder') ?? ''}`;
          return entryLabelPattern.test(label);
        })
        .sort((left, right) => {
          const leftRect = left.getBoundingClientRect();
          const rightRect = right.getBoundingClientRect();
          const leftScore = leftRect.top - leftRect.width * 0.001;
          const rightScore = rightRect.top - rightRect.width * 0.001;
          return leftScore - rightScore;
        })[0] ?? null;
    };

    const fillComposer = (composer: HTMLElement) => {
      composer.focus();
      if (composer instanceof HTMLTextAreaElement || composer instanceof HTMLInputElement) {
        const proto = composer instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(composer, text);
        else composer.value = text;
        const tracker = (composer as unknown as { _valueTracker?: { setValue: (value: string) => void } })._valueTracker;
        if (tracker) tracker.setValue('');
        composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
        composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
        composer.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
        composer.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }

      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(composer);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      if (document.execCommand('insertText', false, text)) {
        composer.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
        return;
      }
      composer.textContent = text;
      composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
    };

    const findSubmitButton = (composer?: HTMLElement): HTMLElement | null => {
      const buttons = Array.from(document.querySelectorAll('button, [role="button"]'));
      const enabled = buttons.filter((candidate): candidate is HTMLElement => {
        if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
        if (candidate.getAttribute('aria-disabled') === 'true') return false;
        const label = `${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''}`.toLowerCase();
        return /发送|发布|post|send/.test(label);
      });
      if (enabled.length === 0) return null;
      if (!composer) return enabled[0] ?? null;
      const rect = composer.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      return enabled
        .slice()
        .sort((left, right) => {
          const leftRect = left.getBoundingClientRect();
          const rightRect = right.getBoundingClientRect();
          const leftDist = Math.hypot((leftRect.left + leftRect.width / 2) - cx, (leftRect.top + leftRect.height / 2) - cy);
          const rightDist = Math.hypot((rightRect.left + rightRect.width / 2) - cx, (rightRect.top + rightRect.height / 2) - cy);
          return leftDist - rightDist;
        })[0] ?? null;
    };

    const dispatchClick = (target: HTMLElement) => {
      target.scrollIntoView({ block: 'center', behavior: 'instant' });
      target.focus();
      const rect = target.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      target.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      target.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      target.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      target.click();
    };

    const poll = () => {
      const composer = clickedEntry ? findComposer() : null;
      if (!composer) {
        if (!clickedEntry) {
          const entry = findEntry();
          if (entry) {
            dispatchClick(entry);
            clickedEntry = true;
          }
        }
        if (Date.now() - start > waitMs) {
          resolve(false);
          return;
        }
        setTimeout(poll, 50);
        return;
      }

      fillComposer(composer);

      const waitForButton = () => {
        const button = findSubmitButton(composer);
        if (button) {
          dispatchClick(button);
          resolve(true);
          return;
        }
        if (Date.now() - start > waitMs) {
          resolve(false);
          return;
        }
        setTimeout(waitForButton, 50);
      };

      setTimeout(waitForButton, 120);
    };

    poll();
  });
}

function mainWorldInjectFilesToInput(
  selector: string,
  dataUrls: readonly string[],
  filenamePrefix: string,
  extension: string,
  waitMs: number,
  suppressTriggerClicks = false,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const dataUrlToFile = (dataUrl: string, filename: string): File => {
      const [header, data] = dataUrl.split(',');
      const mime = header.match(/:(.*?);/)?.[1] ?? 'application/octet-stream';
      const binary = atob(data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return new File([bytes], filename, { type: mime });
    };

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const dispatchClick = (target: HTMLElement) => {
      target.scrollIntoView({ block: 'center', behavior: 'instant' });
      target.focus();
      const rect = target.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      target.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      target.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      target.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      target.click();
    };

    const findTrigger = (): HTMLElement | null => {
      const active = document.activeElement;
      if (active instanceof HTMLElement) {
        const nearest = active.parentElement?.querySelector('div[tabindex="0"], button, [role="button"]');
        if (nearest instanceof HTMLElement && isVisible(nearest)) return nearest;
      }

      const candidates = Array.from(document.querySelectorAll('div[tabindex="0"], button, [role="button"]'));
      return candidates.find((candidate): candidate is HTMLElement => {
        if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
        const label = `${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''}`.toLowerCase();
        return /图片|相册|上传|photo|image/.test(label) || candidate.querySelector('svg');
      }) ?? null;
    };

    const findBestInput = (): HTMLInputElement | null => {
      const inputs = Array.from(document.querySelectorAll(selector))
        .filter((candidate): candidate is HTMLInputElement =>
          candidate instanceof HTMLInputElement && candidate.type === 'file' && !candidate.disabled,
        );
      if (inputs.length === 0) return null;
      return inputs[inputs.length - 1] ?? null;
    };

    const poll = () => {
      const input = findBestInput();
      if (input) {
        const dt = new DataTransfer();
        dataUrls.forEach((url, index) => dt.items.add(dataUrlToFile(url, `${filenamePrefix}-${index}.${extension}`)));
        input.files = dt.files;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        resolve(true);
        return;
      }

      if (!suppressTriggerClicks) {
        const trigger = findTrigger();
        if (trigger) dispatchClick(trigger);
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }

      setTimeout(poll, 50);
    };

    poll();
  });
}

function mainWorldOpenAndFillContentEditablePost(
  contentSelector: string,
  text: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const normalizeComposer = (candidate: Element | null): HTMLElement | null => {
      if (!(candidate instanceof HTMLElement)) return null;
      const composer =
        candidate.closest('[contenteditable="true"], [role="textbox"], textarea') as HTMLElement | null ?? candidate;
      if (!isVisible(composer)) return null;
      if (
        composer instanceof HTMLElement &&
        (composer.getAttribute('role') === 'textbox' ||
          composer.getAttribute('contenteditable') === 'true' ||
          composer instanceof HTMLTextAreaElement)
      ) {
        return composer;
      }
      return null;
    };

    const findComposer = (): HTMLElement | null => {
      const candidates = Array.from(document.querySelectorAll(contentSelector));
      const direct = candidates
        .map((candidate) => normalizeComposer(candidate))
        .find((candidate): candidate is HTMLElement => !!candidate);
      if (direct) return direct;

      const active = normalizeComposer(document.activeElement);
      if (active) return active;

      const dialogFallback = Array.from(document.querySelectorAll('div[role="dialog"] [contenteditable="true"], div[role="dialog"] [role="textbox"], div[role="dialog"] textarea'))
        .map((candidate) => normalizeComposer(candidate))
        .find((candidate): candidate is HTMLElement => !!candidate);
      if (dialogFallback) return dialogFallback;

      return null;
    };

    const fillComposer = (composer: HTMLElement) => {
      composer.focus();
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(composer);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      if (!document.execCommand('insertText', false, text)) {
        composer.textContent = text;
      }

      composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
      resolve(true);
    };

    const poll = () => {
      const composer = findComposer();
      if (composer) {
        fillComposer(composer);
        return;
      }
      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 50);
    };

    poll();
  });
}

function mainWorldOpenPlaceholderComposerAndFill(
  hints: readonly string[],
  text: string,
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const lowerHints = hints.map((hint) => hint.toLowerCase());
    let openerRect: DOMRect | null = null;

    const isSearchLike = (candidate: HTMLElement): boolean => {
      const meta = [
        candidate.innerText ?? '',
        candidate.textContent ?? '',
        candidate.getAttribute('placeholder') ?? '',
        candidate.getAttribute('data-placeholder') ?? '',
        candidate.getAttribute('aria-label') ?? '',
        candidate.getAttribute('title') ?? '',
      ].join(' ').toLowerCase();
      return /search|搜索/.test(meta);
    };

    const normalizeComposer = (candidate: Element | null): HTMLElement | null => {
      if (!(candidate instanceof HTMLElement)) return null;
      const composer =
        candidate.closest('[contenteditable="true"], [role="textbox"], textarea, input[type="text"]') as HTMLElement | null
        ?? candidate;
      if (!isVisible(composer)) return null;
      if (isSearchLike(composer)) return null;
      if (
        composer instanceof HTMLTextAreaElement ||
        composer instanceof HTMLInputElement ||
        composer.getAttribute('contenteditable') === 'true' ||
        composer.getAttribute('role') === 'textbox'
      ) {
        return composer;
      }
      return null;
    };

    const click = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      el.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      el.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      el.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      el.click();
    };

    const findComposer = (): HTMLElement | null => {
      const active = normalizeComposer(document.activeElement);
      if (active) return active;

      const candidates = Array.from(document.querySelectorAll('[contenteditable="true"], [role="textbox"], textarea, input[type="text"]'))
        .map((candidate) => normalizeComposer(candidate))
        .filter((candidate): candidate is HTMLElement => !!candidate);

      if (candidates.length === 0) return null;
      if (!openerRect) return null;

      const scored = candidates
        .map((candidate) => {
          const rect = candidate.getBoundingClientRect();
          const dx = Math.abs(rect.left - openerRect!.left);
          const dy = Math.abs(rect.top - openerRect!.top);
          let score = dx + dy * 2;
          if (rect.top > openerRect!.bottom - 20) score -= 500;
          if (rect.width > 200) score -= 200;
          return { candidate, score };
        })
        .sort((a, b) => a.score - b.score);

      return scored[0]?.candidate ?? null;
    };

    const findOpener = (): HTMLElement | null => {
      const candidates = Array.from(document.querySelectorAll('div, button, a, span, p'))
        .filter((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate));

      const matches = candidates
        .map((candidate) => {
          const meta = [
            candidate.innerText ?? '',
            candidate.textContent ?? '',
            candidate.getAttribute('placeholder') ?? '',
            candidate.getAttribute('data-placeholder') ?? '',
            candidate.getAttribute('aria-label') ?? '',
            candidate.getAttribute('title') ?? '',
          ].join(' ').toLowerCase();
          if (!lowerHints.some((hint) => meta.includes(hint))) return null;
          const clickable =
            (candidate.closest('button, [role="button"], a, div[tabindex], label') as HTMLElement | null) ?? candidate;
          if (!isVisible(clickable)) return null;
          if (isSearchLike(clickable)) return null;
          const rect = clickable.getBoundingClientRect();
          let score = rect.top;
          if (rect.top < window.innerHeight * 0.45) score -= 2_000;
          score += Math.abs(rect.left + rect.width / 2 - window.innerWidth / 2);
          if (rect.width > 220) score -= 500;
          return { clickable, score };
        })
        .filter((candidate): candidate is { clickable: HTMLElement; score: number } => !!candidate);

      return matches.sort((a, b) => a.score - b.score)[0]?.clickable ?? null;
    };

    const fillComposer = (composer: HTMLElement) => {
      composer.focus();
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(composer);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      if (!document.execCommand('insertText', false, text)) {
        composer.textContent = text;
      }

      composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
      resolve(true);
    };

    const poll = () => {
      const composer = findComposer();
      if (composer) {
        fillComposer(composer);
        return;
      }

      const opener = findOpener();
      if (opener) {
        openerRect = opener.getBoundingClientRect();
        click(opener);
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }
      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldOpenBlueskyComposerDialog(waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    let clickedAt = 0;

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const click = (el: HTMLElement) => {
      const target = (el.closest('button, a, [role="button"], div') as HTMLElement | null) ?? el;
      target.scrollIntoView({ block: 'center', behavior: 'instant' });
      target.focus();
      target.click();
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, button: 0 }));
    };

    const isReady = (): boolean => {
      return Array.from(document.querySelectorAll(
        'div[role="dialog"] div[contenteditable="true"], div[role="dialog"] [role="textbox"], div[role="textbox"][contenteditable="true"], textarea[data-testid="composerTextArea"]',
      ))
        .some((el) => el instanceof HTMLElement && isVisible(el));
    };

    const findButton = (): HTMLElement | null => {
      return Array.from(document.querySelectorAll('button, a, div[role="button"]'))
        .find((el): el is HTMLElement => {
          if (!(el instanceof HTMLElement) || !isVisible(el)) return false;
          const text = `${el.innerText} ${el.getAttribute('aria-label') ?? ''}`.toLowerCase();
          return /(^|\s)(new post|create post|compose|新帖文|发帖)(\s|$)/.test(text);
        }) ?? null;
    };

    const findInlineComposer = (): HTMLElement | null => {
      return Array.from(document.querySelectorAll('button, a, div[role="button"], div'))
        .find((el): el is HTMLElement => {
          if (!(el instanceof HTMLElement) || !isVisible(el)) return false;
          const text = `${el.innerText} ${el.getAttribute('aria-label') ?? ''}`.toLowerCase();
          return /发生了什么新鲜事|what'?s up|what are you up to/.test(text);
        }) ?? null;
    };

    const poll = () => {
      if (isReady()) {
        resolve(true);
        return;
      }

      const button = findButton();
      if (button && Date.now() - clickedAt > 800) {
        clickedAt = Date.now();
        click(button);
      }

      const inlineComposer = findInlineComposer();
      if (inlineComposer && Date.now() - clickedAt > 800) {
        clickedAt = Date.now();
        click(inlineComposer);
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }

      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldClickBlueskyComposerImageButton(waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const click = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const shared = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y };
      el.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mousedown', { ...shared, button: 0 }));
      el.dispatchEvent(new PointerEvent('pointerup', { ...shared, pointerId: 1, pointerType: 'mouse' }));
      el.dispatchEvent(new MouseEvent('mouseup', { ...shared, button: 0 }));
      el.dispatchEvent(new MouseEvent('click', { ...shared, button: 0 }));
      el.click();
    };

    const findButton = (): HTMLElement | null => {
      const dialog = Array.from(document.querySelectorAll('div[role="dialog"]'))
        .find((el): el is HTMLElement => el instanceof HTMLElement && isVisible(el));
      if (!dialog) return null;

      const explicitButton = dialog.querySelector('button[data-testid="openMediaBtn"]');
      if (explicitButton instanceof HTMLElement && isVisible(explicitButton)) {
        return explicitButton;
      }

      const explicit = Array.from(dialog.querySelectorAll('button, [role="button"], label'))
        .find((el): el is HTMLElement => {
          if (!(el instanceof HTMLElement) || !isVisible(el)) return false;
          const text = `${el.innerText} ${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('title') ?? ''}`.toLowerCase();
          return /image|photo|media|upload|图片|照片/.test(text) || !!el.querySelector('input[type="file"]');
        }) ?? null;

      if (explicit) return explicit;

      const dialogRect = dialog.getBoundingClientRect();
      const iconButtons = Array.from(dialog.querySelectorAll('button, [role="button"], label'))
        .filter((el): el is HTMLElement => {
          if (!(el instanceof HTMLElement) || !isVisible(el)) return false;
          if (el.querySelector('input[type="file"]')) return true;
          const text = `${el.innerText} ${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('title') ?? ''}`.trim();
          if (text.length > 0 && !/gif|emoji|表情/.test(text.toLowerCase())) return false;
          const rect = el.getBoundingClientRect();
          const inFooter = rect.top > dialogRect.bottom - 90;
          const squareLike = rect.width <= 40 && rect.height <= 40;
          const onLeftSide = rect.left < dialogRect.left + 180;
          return inFooter && squareLike && onLeftSide;
        })
        .sort((left, right) => {
          const leftRect = left.getBoundingClientRect();
          const rightRect = right.getBoundingClientRect();
          return leftRect.left - rightRect.left;
        });

      return iconButtons[0] ?? null;
    };

    const poll = () => {
      const button = findButton();
      if (button) {
        click(button);
        resolve(true);
        return;
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }

      setTimeout(poll, 120);
    };

    poll();
  });
}

function mainWorldDropFilesOnBlueskyComposer(
  dataUrls: readonly string[],
  waitMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const dataUrlToFile = (dataUrl: string, filename: string): File => {
      const [header, data] = dataUrl.split(',');
      const mime = header.match(/:(.*?);/)?.[1] ?? 'application/octet-stream';
      const binary = atob(data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return new File([bytes], filename, { type: mime });
    };

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const getDialog = (): HTMLElement | null =>
      Array.from(document.querySelectorAll('div[role="dialog"]'))
        .find((el): el is HTMLElement => el instanceof HTMLElement && isVisible(el)) ?? null;

    const getTarget = (dialog: HTMLElement): HTMLElement | null =>
      (Array.from(dialog.querySelectorAll('div[contenteditable="true"], [role="textbox"], textarea'))
        .find((el): el is HTMLElement => el instanceof HTMLElement && isVisible(el)) ?? dialog);

    const getImageCount = (dialog: HTMLElement): number =>
      Array.from(dialog.querySelectorAll('img'))
        .filter((img): img is HTMLImageElement => img instanceof HTMLImageElement && isVisible(img))
        .length;

    const initialDialog = getDialog();
    const initialImageCount = initialDialog ? getImageCount(initialDialog) : 0;
    let dropped = false;

    const dispatchDrop = (target: HTMLElement): boolean => {
      try {
        const dt = new DataTransfer();
        dataUrls.forEach((url, index) => dt.items.add(dataUrlToFile(url, `bluesky-post-${index}.png`)));

        const createEvent = (type: string): Event => {
          try {
            return new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt });
          } catch {
            const event = new Event(type, { bubbles: true, cancelable: true });
            Object.defineProperty(event, 'dataTransfer', { value: dt });
            return event;
          }
        };

        target.dispatchEvent(createEvent('dragenter'));
        target.dispatchEvent(createEvent('dragover'));
        target.dispatchEvent(createEvent('drop'));
        dropped = true;
        return true;
      } catch {
        return false;
      }
    };

    const poll = () => {
      const dialog = getDialog();
      if (!dialog) {
        if (Date.now() - start > waitMs) resolve(false);
        else setTimeout(poll, 120);
        return;
      }

      if (dropped && getImageCount(dialog) > initialImageCount) {
        resolve(true);
        return;
      }

      if (!dropped) {
        const target = getTarget(dialog);
        if (target && dispatchDrop(target)) {
          setTimeout(poll, 250);
          return;
        }
      }

      if (Date.now() - start > waitMs) {
        resolve(false);
        return;
      }

      setTimeout(poll, 150);
    };

    poll();
  });
}

// ---------------------------------------------------------------------------
// Messaging helpers
// ---------------------------------------------------------------------------

const sendMessageToTab = <T>(tabId: number, message: BackgroundToContentMessage): Promise<T> =>
  new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Content script response timeout')), 30_000);
    chrome.tabs.sendMessage(tabId, message, (response: T) => {
      clearTimeout(timeout);
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });

const broadcastStatus = (platformId: string): void => {
  const status = tracker.get(platformId);
  if (status) {
    chrome.runtime.sendMessage({ type: 'sync:status-update', platformId, status }).catch(() => {});
  }
};

const broadcastAllStatuses = (): void => {
  for (const [platformId] of tracker.getAll()) {
    broadcastStatus(platformId);
  }
};

const saveSyncRecord = async (job: SyncJob): Promise<void> => {
  const record: SyncRecord = {
    id: job.id,
    timestamp: Date.now(),
    contentType: job.contentType,
    title: job.title,
    contentPreview: job.content.slice(0, 100),
    results: job.platformIds.map((platformId) => {
      const status = tracker.get(platformId);
      if (!status) return { platformId, status: 'failed' as const, error: 'Unknown' };
      if (status.state === 'success') return { platformId, status: 'success' as const, url: status.url };
      if (status.state === 'skipped') return { platformId, status: 'skipped' as const };
      return { platformId, status: 'failed' as const, error: status.state === 'failed' ? status.error : 'Incomplete' };
    }),
  };
  await appendSyncRecord(record);
};
