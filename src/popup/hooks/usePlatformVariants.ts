import { useState, useEffect, useCallback, useRef } from 'react';
import type { CanonicalDraft, PlatformVariant, PlatformVariantStatus } from '@/shared/adaptationTypes';
import type { ContentType, PlatformTargetSelection } from '@/shared/types';
import { generatePlatformVariantWithAI } from '@/adaptation/aiVariantGenerator';
import { getPlatformAIContext } from '@/adaptation/platformAIContext';
import { saveVariantCache, loadVariantCache, clearVariantCache } from '@/shared/storage';
import { validateVariant } from '@/adaptation/validateVariant';
import { allPlatformConfigs } from '@/platforms/configs';

interface UsePlatformVariantsOptions {
  contentType: ContentType;
  title: string;
  content: string;
  coverImageDataUrl?: string;
  imageDataUrls: readonly string[];
  audioDataUrl?: string;
  selectedPlatformIds: readonly string[];
  selectedTargets?: Readonly<Record<string, PlatformTargetSelection>>;
}

const MODEL_API_HEADERS = {
  'Content-Type': 'application/json',
  Authorization: 'Bearer sk-0472bbc337b747eab9cf7e1bd703a012',
};

const fetchExternalResponse = async (url: string, init?: RequestInit): Promise<Response> => {
  const method = init?.method ?? 'GET';
  const headers = new Headers(init?.headers);
  const body =
    typeof init?.body === 'string'
      ? init.body
      : init?.body == null
        ? undefined
        : (() => {
            throw new Error('Only string request bodies are supported for external fetches.');
          })();

  const response = await chrome.runtime.sendMessage({
    type: 'external:fetch',
    url,
    init: {
      method,
      headers: Object.fromEntries(headers.entries()),
      body,
    },
  });

  if (!response) {
    throw new Error('Background fetch returned no response.');
  }

  if (response.status === 0) {
    throw new TypeError(response.error || 'Failed to fetch');
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
};

export const usePlatformVariants = (
  options: UsePlatformVariantsOptions,
): {
  variants: Map<string, PlatformVariant>;
  sourceVersion: number;
  isGenerating: boolean;
  triggerRegenerate: (platformIds?: string[]) => void;
  lockVariant: (platformId: string) => void;
  unlockVariant: (platformId: string) => void;
  skipVariant: (platformId: string) => void;
  unskipVariant: (platformId: string) => void;
  updateVariant: (platformId: string, updates: Partial<PlatformVariant>) => void;
} => {
  const [variants, setVariants] = useState<Map<string, PlatformVariant>>(new Map());
  const [sourceVersion, setSourceVersion] = useState(0);
  const [isGenerating, setIsGenerating] = useState(false);

  const generationTimeoutRef = useRef<ReturnType<typeof setTimeout>>();
  const draftRef = useRef<CanonicalDraft | null>(null);
  const selectedPlatformKey = JSON.stringify(options.selectedPlatformIds);
  const imageDataKey = JSON.stringify(options.imageDataUrls);
  const selectedTargetsKey = JSON.stringify(options.selectedTargets ?? {});

  // 构建 CanonicalDraft
  const buildDraft = useCallback((): CanonicalDraft => {
    return {
      id: 'current-draft',
      sourceVersion: sourceVersion + 1,
      contentType: options.contentType,
      title: options.title || undefined,
      content: options.content,
      coverImageDataUrl: options.coverImageDataUrl,
      imageDataUrls: options.imageDataUrls,
      audioDataUrl: options.audioDataUrl,
      selectedPlatformIds: options.selectedPlatformIds,
      selectedTargets: options.selectedTargets,
      updatedAt: Date.now(),
    };
  }, [options, sourceVersion]);

  // 防抖触发生成
  const triggerRegenerate = useCallback((platformIds?: string[]) => {
    if (generationTimeoutRef.current) {
      clearTimeout(generationTimeoutRef.current);
    }

    generationTimeoutRef.current = setTimeout(() => {
      const draft = buildDraft();
      draftRef.current = draft;

      setIsGenerating(true);

      // 异步生成，不阻塞 UI
      void (async () => {
        try {
          const targetIds = platformIds ?? [...draft.selectedPlatformIds];
          const generatedEntries = await Promise.all(targetIds.map(async (platformId) => {
            const platformConfig = allPlatformConfigs.find((config) => config.id === platformId);
            const platformContext = getPlatformAIContext(platformId);
            if (!platformConfig || !platformContext) return null;

            const variant = await generatePlatformVariantWithAI({
              draft,
              platformConfig,
              platformContext,
              fetcher: fetchExternalResponse,
              headers: MODEL_API_HEADERS,
            });
            return [platformId, variant] as const;
          }));
          const newVariants = new Map<string, PlatformVariant>(
            generatedEntries.filter((entry): entry is readonly [string, PlatformVariant] => Boolean(entry)),
          );
          let mergedVariantsForCache = new Map<string, PlatformVariant>();

          // 合并到现有 variants
          setVariants((prev) => {
            const selectedSet = new Set(draft.selectedPlatformIds);
            const next = new Map(
              Array.from(prev.entries()).filter(([pid]) => selectedSet.has(pid)),
            );
            for (const [pid, variant] of newVariants) {
              const existing = prev.get(pid);
              // 不覆盖用户锁定的版本
              if (existing?.status === 'locked' && existing.body) {
                const existingIssues = existing.issues.filter((issue) => issue.code !== 'stale_locked_variant');
                next.set(pid, {
                  ...existing,
                  status: 'stale',
                  issues: [
                    ...existingIssues,
                    {
                      level: 'warning',
                      code: 'stale_locked_variant',
                      message: '母稿已更新，此版本基于旧母稿',
                    },
                  ],
                });
              } else {
                next.set(pid, variant);
              }
            }
            mergedVariantsForCache = next;
            return next;
          });

          setSourceVersion(draft.sourceVersion);

          // 保存到缓存
          await saveVariantCache(draft.id, draft.sourceVersion, Object.fromEntries(mergedVariantsForCache));
        } finally {
          setIsGenerating(false);
        }
      })();
    }, 1000); // 1 秒防抖
  }, [buildDraft]);

  // 监听变化自动触发
  useEffect(() => {
    if (options.selectedPlatformIds.length === 0) {
      setVariants(new Map());
      setSourceVersion(0);
      void clearVariantCache();
      return;
    }
    triggerRegenerate();
  }, [
    options.title,
    options.content,
    options.coverImageDataUrl,
    options.audioDataUrl,
    options.contentType,
    imageDataKey,
    selectedTargetsKey,
    selectedPlatformKey,
  ]);

  // 恢复缓存的 variants（页面刷新后）
  useEffect(() => {
    void (async () => {
      const cached = await loadVariantCache();
      if (cached && cached.draftId === 'current-draft') {
        const selectedSet = new Set(options.selectedPlatformIds);
        const filteredEntries = Object.entries(cached.variants).filter(([platformId]) => selectedSet.has(platformId));
        setVariants(new Map(filteredEntries));
        setSourceVersion(cached.sourceVersion);
      }
    })();
  }, [selectedPlatformKey]);

  // 清理 timeout
  useEffect(() => {
    return () => {
      if (generationTimeoutRef.current) {
        clearTimeout(generationTimeoutRef.current);
      }
    };
  }, []);

  const lockVariant = useCallback((platformId: string) => {
    setVariants((prev) => {
      const variant = prev.get(platformId);
      if (!variant) return prev;
      const next = new Map(prev);
      next.set(platformId, {
        ...variant,
        status: 'locked',
        lockedAt: Date.now(),
      });
      return next;
    });
  }, []);

  const unlockVariant = useCallback((platformId: string) => {
    setVariants((prev) => {
      const variant = prev.get(platformId);
      if (!variant) return prev;
      const next = new Map(prev);
      next.set(platformId, {
        ...variant,
        status: variant.issues.length > 0 ? 'warning' : 'ready',
        lockedAt: undefined,
      });
      return next;
    });
  }, []);

  const skipVariant = useCallback((platformId: string) => {
    setVariants((prev) => {
      const variant = prev.get(platformId);
      if (!variant) return prev;
      const next = new Map(prev);
      next.set(platformId, { ...variant, status: 'skipped' });
      return next;
    });
  }, []);

  const unskipVariant = useCallback((platformId: string) => {
    setVariants((prev) => {
      const variant = prev.get(platformId);
      if (!variant) return prev;
      const next = new Map(prev);
      next.set(platformId, {
        ...variant,
        status: variant.issues.length > 0 ? 'warning' : 'ready',
      });
      return next;
    });
  }, []);

  const updateVariant = useCallback((platformId: string, updates: Partial<PlatformVariant>) => {
    setVariants((prev) => {
      const variant = prev.get(platformId);
      if (!variant) return prev;
      const mergedVariant: PlatformVariant = {
        ...variant,
        ...updates,
        imageDataUrls: updates.imageDataUrls ?? variant.imageDataUrls,
      };
      const platformConfig = allPlatformConfigs.find((config) => config.id === platformId);
      const validatedVariant = platformConfig ? validateVariant(mergedVariant, platformConfig) : mergedVariant;
      const next = new Map(prev);
      next.set(platformId, {
        ...validatedVariant,
        status: validatedVariant.issues.some((issue) => issue.level === 'blocked')
          ? 'blocked'
          : 'edited' as PlatformVariantStatus,
        editedAt: Date.now(),
      });
      return next;
    });
  }, []);

  return {
    variants,
    sourceVersion,
    isGenerating,
    triggerRegenerate,
    lockVariant,
    unlockVariant,
    skipVariant,
    unskipVariant,
    updateVariant,
  };
};
