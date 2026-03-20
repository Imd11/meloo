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
import { appendSyncRecord } from '@/shared/storage';

const tracker = new StatusTracker();
let cancelled = false;
export const getTracker = (): StatusTracker => tracker;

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

const shouldAttemptInternalApiFirst = (config: PlatformConfig, job: SyncJob): boolean => {
  const mode = config.execution?.mode;
  if (!mode || mode === 'dom') return false;
  if (!job.autoPublish) return false;
  const internalApi = config.execution?.internalApi;
  if (!internalApi) return false;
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
  func: (...args: any[]) => T,
  args: any[] = [],
  retries = 2,
): Promise<T | undefined> => {
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const [result] = await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func,
        args,
      });
      return result?.result as T | undefined;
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
  const resolver = config.publishUrlResolver;
  if (!resolver) return;

  const tab = await chrome.tabs.get(tabId);
  const currentUrl = tab.url ?? '';
  const match = currentUrl.match(new RegExp(resolver.urlPattern));
  if (!match?.[1]) return; // can't resolve — stay on current page

  const finalUrl = resolver.urlTemplate.replace('{value}', match[1]);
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
      func: (...args: any[]) => T,
      args: any[] = [],
      retries = 2,
    ): Promise<T | undefined> => {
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

    if (cancelled) return;

    tracker.update(platformId, { state: 'publishing' });
    broadcastStatus(platformId);

    const platformContent = getPlatformTextContent(platformId, job.content, job.contentType);
    const textToFill = platformContent.slice(0, config.limits.textLength);
    const selectedTarget = job.targets?.[platformId];

    if ((platformId === 'reddit' || platformId === 'zsxq') && config.targetSelection?.required && !selectedTarget?.id) {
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

    if (platformId === 'zsxq' && selectedTarget?.id) {
      await chrome.tabs.update(tabId, { url: `https://wx.zsxq.com/dweb2/index/group/${encodeURIComponent(selectedTarget.id)}` });
      try {
        await waitForTabLoadComplete(tabId, 8_000);
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
      await activateTabAndFocusWindow(tabId);
    }

    if (platformId === 'substack') {
      if (job.contentType === 'article') {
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

      if (job.contentType === 'post') {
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
          [textToFill, config.waitCondition?.timeoutMs ?? 8_000],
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

    if (platformId === 'douyin' || platformId === 'kuaishou') {
      if (platformId === 'douyin') {
        const imagePostReady = await runMainWorld<boolean>(
          mainWorldOpenDouyinImagePostTab,
          [config.waitCondition?.timeoutMs ?? 8_000],
        );
        if (imagePostReady !== true) {
          tracker.update(platformId, { state: 'failed', error: '未切换到抖音发布图文页' });
          broadcastStatus(platformId);
          return;
        }
      }

      if (platformId === 'kuaishou') {
        const imagePostReady = await runMainWorld<boolean>(
          mainWorldOpenKuaishouImagePostTab,
          [config.waitCondition?.timeoutMs ?? 8_000],
        );
        if (imagePostReady !== true) {
          tracker.update(platformId, { state: 'failed', error: '未切换到快手上传图文页' });
          broadcastStatus(platformId);
          return;
        }
      }

      if (jobHasMedia(job)) {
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
          tracker.update(platformId, {
            state: 'failed',
            error: platformId === 'douyin' ? '抖音图片上传入口未就绪' : '快手图片上传入口未就绪',
          });
          broadcastStatus(platformId);
          return;
        }

        await new Promise((resolve) => setTimeout(resolve, 400));
      }

      if (textToFill) {
        let fillResult = await runMainWorld<boolean>(
          mainWorldFillField,
          ['textarea[placeholder*="描述"], textarea[placeholder*="作品描述"], [placeholder*="添加作品描述"], [data-placeholder*="描述"][contenteditable="true"], div[contenteditable="true"][data-placeholder*="描述"]', textToFill, config.waitCondition?.timeoutMs ?? 8_000],
        );

        if (fillResult !== true) {
          fillResult = await runMainWorld<boolean>(
            mainWorldFillField,
            ['textarea, div[contenteditable="true"]', textToFill, config.waitCondition?.timeoutMs ?? 8_000],
          );
        }

        if (fillResult !== true) {
          tracker.update(platformId, {
            state: 'failed',
            error: platformId === 'douyin' ? '未找到抖音描述输入框' : '未找到快手描述输入框',
          });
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
        tracker.update(platformId, {
          state: 'failed',
          error: platformId === 'douyin' ? '未找到抖音可发布按钮' : '未找到快手可发布按钮',
        });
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

      tracker.update(platformId, {
        state: 'failed',
        error: platformId === 'douyin' ? '抖音已尝试发布，但未确认结果' : '快手已尝试发布，但未确认结果',
      });
      broadcastStatus(platformId);
      return;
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
      (platformId === 'dedao' && job.contentType === 'post') ||
      (platformId === 'baijiahao' && job.contentType === 'post') ||
      platformId === 'bilibili-post' ||
      platformId === 'zhihu-thought'
    ) {
      if (platformId === 'dedao') {
        await chrome.tabs.update(tabId, { url: 'https://www.dedao.cn/knowledge/home' });
        try {
          await waitForTabLoadComplete(tabId, 8_000);
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 800));
        }
      } else if (platformId === 'baijiahao') {
        await chrome.tabs.update(tabId, { url: 'https://baijiahao.baidu.com/builder/rc/edit?type=events' });
        try {
          await waitForTabLoadComplete(tabId, 8_000);
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 800));
        }
      }

      const shouldUploadBeforeText = platformId === 'dedao' && jobHasMedia(job);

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
        let fillResult: boolean | undefined;
        if (platformId === 'dedao') {
          fillResult = await runMainWorld<boolean>(
            mainWorldFillDedaoFieldAfterDraftRestore,
            ['#richEditor', textToFill, config.waitCondition?.timeoutMs ?? 10_000, 1_200],
          );
        } else if (platformId === 'bilibili-post') {
          fillResult = await runMainWorld<boolean>(
            mainWorldFillBilibiliDynamicComposer,
            [textToFill, config.waitCondition?.timeoutMs ?? 10_000],
          );
        } else if (platformId === 'zhihu-thought') {
          fillResult = await runMainWorld<boolean>(
            mainWorldFillZhihuThoughtComposer,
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
        } else if (platformId === 'baijiahao') {
          uploadResult = await runMainWorld<boolean>(
            mainWorldUploadBaijiahaoDynamicImages,
            [limitedImages, 8_000],
          );
        } else if (platformId === 'zhihu-thought') {
          uploadResult = await runMainWorld<boolean>(
            mainWorldUploadZhihuThoughtImages,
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

        if (uploadResult !== true && platformId === 'baijiahao') {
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
      if (step === 'uploadImages') return job.imageDataUrls.length > 0 || (job.contentType === 'article' && !!job.coverImageDataUrl && !config.selectors.coverImageUpload);
      if (step === 'uploadCoverImage') return job.contentType === 'article' && !!job.coverImageDataUrl;
      if (step === 'uploadAudio') return !!job.audioDataUrl;
      return true;
    });

    // --- MAIN-world text fill first; only inject content.js if remaining steps really need it ---
    const shouldPasteMarkdown = (
      platformId === 'note' ||
      platformId === 'toutiao-article' ||
      platformId === 'weibo-article' ||
      platformId === 'sohu' ||
      platformId === 'zhihu' ||
      platformId === 'bilibili' ||
      platformId === 'baijiahao' ||
      platformId === 'csdn'
    ) && hasFillContent && textToFill;
    const noteHtmlToFill = shouldPasteMarkdown
      ? String(marked.parse(textToFill))
      : '';

    if (job.contentType === 'article' && textToFill && (platformId === 'bilibili' || platformId === 'baijiahao' || platformId === 'csdn')) {
      const customFilled = await runMainWorld<boolean>(
        platformId === 'bilibili'
          ? mainWorldFillBilibiliArticle
          : platformId === 'baijiahao'
            ? mainWorldFillBaijiahaoArticle
            : mainWorldFillCsdnArticle,
        [job.title, textToFill, noteHtmlToFill, config.waitCondition?.timeoutMs ?? 15_000],
      );
      if (customFilled !== true) {
        tracker.update(platformId, { state: 'failed', error: '未找到可写入的标题或正文输入区' });
        broadcastStatus(platformId);
        return;
      }
    } else {

      if (hasFillTitle && job.title && config.selectors.titleInput) {
        const titleFilled = await runMainWorld<boolean>(
          mainWorldFillTitleField,
          [config.selectors.titleInput, job.title, config.waitCondition?.timeoutMs ?? 8_000],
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
          title: job.title,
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

    const findTarget = (): HTMLElement | null => {
      const candidates = Array.from(document.querySelectorAll(selector));
      const visible = candidates.find((candidate): candidate is HTMLElement => {
        if (!(candidate instanceof HTMLElement)) return false;
        const normalized = (candidate.closest('input, textarea, [contenteditable="true"], [role="textbox"]') as HTMLElement | null) ?? candidate;
        if (!isVisible(normalized)) return false;
        if (normalized instanceof HTMLInputElement || normalized instanceof HTMLTextAreaElement) {
          return !normalized.disabled && !normalized.readOnly;
        }
        return normalized.getAttribute('contenteditable') === 'true' || normalized.getAttribute('role') === 'textbox';
      });
      if (!(visible instanceof HTMLElement)) return null;
      return (visible.closest('input, textarea, [contenteditable="true"], [role="textbox"]') as HTMLElement | null) ?? visible;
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
        selection.removeAllRanges();
        selection.addRange(range);
      }

      document.execCommand('delete', false);
      editor.textContent = '';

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

      if (!document.execCommand('insertText', false, text)) {
        editor.textContent = text;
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
    const selector = '.WritePinV2-Form .public-DraftEditor-content[contenteditable="true"], .WritePinV2-Form .DraftEditor-editorContainer div[contenteditable="true"]';

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const findEditor = (): HTMLElement | null =>
      Array.from(document.querySelectorAll(selector))
        .find((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate))
      ?? null;

    const fill = (editor: HTMLElement) => {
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
        editor.dispatchEvent(new InputEvent('beforeinput', {
          bubbles: true,
          cancelable: true,
          data: text,
          inputType: 'insertText',
        }));
      } catch {
        editor.dispatchEvent(new Event('beforeinput', { bubbles: true, cancelable: true }));
      }

      if (!document.execCommand('insertText', false, text)) {
        editor.textContent = text;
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
      const editor = findEditor();
      if (editor) {
        fill(editor);
        return;
      }

      const openerResult = Array.from(document.querySelectorAll('div, button, span, a'))
        .find((candidate): candidate is HTMLElement => {
          if (!(candidate instanceof HTMLElement) || !isVisible(candidate)) return false;
          const meta = `${candidate.innerText} ${candidate.getAttribute('aria-label') ?? ''} ${candidate.getAttribute('placeholder') ?? ''}`.toLowerCase();
          return /分享此刻的想法|写想法|发布想法|想法/.test(meta);
        });
      if (openerResult) {
        openerResult.click();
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

function mainWorldFillTitleField(selector: string, text: string, waitMs: number): Promise<boolean> {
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

    const isWritable = (el: HTMLElement): boolean => {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        return !el.disabled && !el.readOnly;
      }
      return el.getAttribute('contenteditable') === 'true' || el.getAttribute('role') === 'textbox';
    };

    const normalizeWritable = (el: HTMLElement): HTMLElement | null =>
      (el.closest('input, textarea, [contenteditable="true"], [role="textbox"]') as HTMLElement | null) ?? el;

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

      const fallback = Array.from(
        doc.querySelectorAll('input, textarea, [contenteditable="true"], [role="textbox"]'),
      ).filter((candidate): candidate is HTMLElement => candidate instanceof HTMLElement && isVisible(candidate) && isWritable(candidate));

      if (fallback.length === 0) return null;

      const topCandidates = fallback.filter((candidate) => candidate.getBoundingClientRect().top < window.innerHeight * 0.5);
      const pool = topCandidates.length > 0 ? topCandidates : fallback;
      return pool.sort((a, b) => scoreTitleCandidate(a) - scoreTitleCandidate(b))[0] ?? null;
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

        el.focus();
        setTimeout(() => {
          const sel = ownerWin.getSelection();
          if (sel) {
            const range = ownerDoc.createRange();
            range.selectNodeContents(el);
            sel.removeAllRanges();
            sel.addRange(range);
          }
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
      return el.getAttribute('contenteditable') === 'true' || el.getAttribute('role') === 'textbox';
    };

    const normalizeWritable = (el: HTMLElement): HTMLElement | null =>
      (el.closest('input, textarea, [contenteditable="true"], [role="textbox"]') as HTMLElement | null) ?? el;

    const isTitleLike = (el: HTMLElement): boolean => {
      const meta = [
        el.getAttribute('placeholder') ?? '',
        el.getAttribute('data-placeholder') ?? '',
        el.getAttribute('aria-label') ?? '',
        el.getAttribute('title') ?? '',
        el.textContent ?? '',
      ].join(' ').toLowerCase();
      return /标题|title|headline/.test(meta);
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

      el.focus();
      setTimeout(() => {
        const sel = ownerWin.getSelection();
        if (sel) {
          const range = ownerDoc.createRange();
          range.selectNodeContents(el);
          sel.removeAllRanges();
          sel.addRange(range);
        }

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
        setSelectionToEnd(el);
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
): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' && rect.width > 0 && rect.height > 0;
    };

    const setTextLikeValue = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, value);
      else el.value = value;
      const tracker = (el as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
      if (tracker) tracker.setValue('');
      el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: value }));
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
      el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };

    const click = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window, button: 0 }));
      el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window, button: 0 }));
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, button: 0 }));
      el.click();
    };

    const fillRich = (el: HTMLElement): boolean => {
      const ownerDoc = el.ownerDocument;
      const ownerWin = ownerDoc.defaultView ?? window;
      el.focus();
      const sel = ownerWin.getSelection();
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
        if (htmlText) dt.setData('text/html', htmlText);
        el.dispatchEvent(new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        }));
      } catch {
        // Fall through.
      }
      if ((el.textContent ?? '').trim().length > 0) return true;
      if (htmlText && ownerDoc.execCommand('insertHTML', false, htmlText)) return true;
      if (ownerDoc.execCommand('insertText', false, markdownText)) return true;
      return false;
    };

    const poll = () => {
      const titleEl = document.querySelector('textarea.title-input__inner') as HTMLTextAreaElement | null;
      const richTarget = document.querySelector('div.tiptap.ProseMirror.eva3-editor[contenteditable="true"], div[contenteditable="true"].tiptap.ProseMirror, div[role="textbox"][contenteditable="true"]') as HTMLElement | null;

      if (titleEl && isVisible(titleEl) && richTarget && isVisible(richTarget)) {
        if (title) {
          setTextLikeValue(titleEl, title);
        }
        click(richTarget);

        const titleOk = !title || (titleEl.value ?? '').includes(title.slice(0, Math.min(8, title.length)));
        const bodyOk = fillRich(richTarget);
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

function mainWorldFillBaijiahaoArticle(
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

    const click = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      el.focus();
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window, button: 0 }));
      el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window, button: 0 }));
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, button: 0 }));
      el.click();
    };

    const resolveActiveWritable = (doc: Document = document): HTMLElement | null => {
      const active = doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
      return (active?.closest('[contenteditable="true"], [role="textbox"], input, textarea, body[contenteditable="true"]') as HTMLElement | null) ?? active;
    };

    const fillWritable = (el: HTMLElement, value: string, preferMarkdown: boolean): boolean => {
      const ownerDoc = el.ownerDocument;
      const ownerWin = ownerDoc.defaultView ?? window;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, value);
        else el.value = value;
        const tracker = (el as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
        if (tracker) tracker.setValue('');
        el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: value }));
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
        el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      }

      el.focus();
      const sel = ownerWin.getSelection();
      if (sel) {
        const range = ownerDoc.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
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
        if ((el.textContent ?? '').trim().length > 0) return true;
        if (htmlText && ownerDoc.execCommand('insertHTML', false, htmlText)) return true;
        if (ownerDoc.execCommand('insertText', false, markdownText)) return true;
        return false;
      }

      if (ownerDoc.execCommand('insertText', false, value)) return true;
      el.textContent = value;
      el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: value }));
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
      return true;
    };

    const poll = () => {
      const titleTarget = document.querySelector('div[data-lexical-editor="true"][contenteditable="true"]') as HTMLElement | null;
      let bodyDoc: Document | null = null;
      let bodyTarget: HTMLElement | null = null;

      for (const frame of Array.from(document.querySelectorAll('iframe'))) {
        try {
          const doc = frame.contentDocument;
          if (!doc) continue;
          const body = doc.querySelector('body.view.news-editor-pc[contenteditable="true"], body[contenteditable="true"]');
          if (body instanceof HTMLElement) {
            bodyDoc = doc;
            bodyTarget = body;
            break;
          }
        } catch {
          // Ignore cross-origin iframes.
        }
      }

      if (titleTarget && isVisible(titleTarget) && bodyTarget && isVisible(bodyTarget)) {
        let titleOk = true;
        if (title) {
          click(titleTarget);
          const focusedTitleTarget = resolveActiveWritable();
          titleOk = !!focusedTitleTarget && fillWritable(focusedTitleTarget, title, false);
        }

        click(bodyTarget);
        const focusedBodyTarget = bodyDoc ? resolveActiveWritable(bodyDoc) : bodyTarget;
        const bodyOk = !!focusedBodyTarget && fillWritable(focusedBodyTarget, markdownText, true);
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

    const setTitle = (el: HTMLTextAreaElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      if (setter) setter.call(el, value);
      else el.value = value;
      const tracker = (el as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
      if (tracker) tracker.setValue('');
      el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: value }));
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };

    const fillBody = (el: HTMLElement): boolean => {
      const ownerDoc = el.ownerDocument;
      const ownerWin = ownerDoc.defaultView ?? window;
      el.focus();
      const sel = ownerWin.getSelection();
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
        if (htmlText) dt.setData('text/html', htmlText);
        el.dispatchEvent(new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        }));
      } catch {
        // Fall through.
      }
      if ((el.textContent ?? '').trim().length > 0) return true;
      if (htmlText && ownerDoc.execCommand('insertHTML', false, htmlText)) return true;
      if (ownerDoc.execCommand('insertText', false, markdownText)) return true;
      return false;
    };

    const poll = () => {
      const titleTarget = document.querySelector('textarea#txtTitle, textarea.el_mcm-textarea__inner') as HTMLTextAreaElement | null;
      let bodyTarget: HTMLElement | null = null;
      for (const frame of Array.from(document.querySelectorAll('iframe'))) {
        try {
          const doc = frame.contentDocument;
          if (!doc) continue;
          const body = doc.querySelector('body.htmledit_views[contenteditable="true"], body.cke_editable[contenteditable="true"], body[contenteditable="true"]');
          if (body instanceof HTMLElement) {
            bodyTarget = body;
            break;
          }
        } catch {
          // Ignore cross-origin iframes.
        }
      }

      if (titleTarget && isVisible(titleTarget) && bodyTarget && isVisible(bodyTarget)) {
        const titleOk = !title || (setTitle(titleTarget, title), (titleTarget.value ?? '').includes(title.slice(0, Math.min(8, title.length))));
        const bodyOk = fillBody(bodyTarget);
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
      return /上传图文|拖拽图片到此处或点击上传|上传图片|作品描述|编辑图片|添加图片|清空并重新上传/.test(bodyText) &&
        !/拖拽视频到此处或点击上传|上传视频/.test(bodyText);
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

function mainWorldFillSubstackNoteComposer(text: string, waitMs: number): Promise<boolean> {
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
        dt.setData('text/html', `<p>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`);
        composer.dispatchEvent(new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        }));
      } catch {
        // Ignore and continue with text insertion fallbacks.
      }

      const currentText = (composer.textContent ?? '').trim();
      if (!currentText) {
        if (!document.execCommand('insertText', false, text)) {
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

      composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
    };

    const poll = () => {
      const composer = findComposerRoot();
      if (composer) {
        fillComposer(composer);
        setTimeout(() => {
          const finalText = (composer.textContent ?? '').trim();
          resolve(finalText.length > 0);
        }, 120);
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
      // Scroll into view and focus
      btn.scrollIntoView({ block: 'center', behavior: 'instant' });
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
      const clickable = findTopCardTarget(target);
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
