import { useEffect, useMemo, useState } from 'react';
import type { CanonicalDraft, PlatformVariant } from '@/shared/adaptationTypes';
import type { ContentType, PlatformTargetSelection } from '@/shared/types';
import { generateAllVariants } from '@/adaptation/adaptationEngine';
import { generatePlatformVariantWithAI } from '@/adaptation/aiVariantGenerator';
import { getPlatformAIContext } from '@/adaptation/platformAIContext';
import { validateVariant } from '@/adaptation/validateVariant';
import { allPlatformConfigs } from '@/platforms/configs';
import { getDeepSeekHeaders } from '@/shared/deepseekAuth';
import { loadVariantCache, saveVariantCache, type VariantCacheData } from '@/shared/storage';

interface UsePlatformVariantsOptions {
  draftId: string;
  contentType: ContentType;
  title: string;
  content: string;
  coverImageDataUrl?: string;
  imageDataUrls: readonly string[];
  audioDataUrl?: string;
  selectedPlatformIds: readonly string[];
  selectedTargets?: Readonly<Record<string, PlatformTargetSelection>>;
}

type Source = Omit<CanonicalDraft, 'selectedPlatformIds' | 'sourceVersion' | 'updatedAt'>;
interface VariantState {
  source: Source;
  draft: CanonicalDraft;
  variants: Map<string, PlatformVariant>;
  modified: boolean;
}

function prepareVariants(source: Source, ids: readonly string[], previous?: VariantState): VariantState {
  const draft = {
    ...source,
    selectedPlatformIds: ids,
    updatedAt: Date.now(),
    sourceVersion: (previous?.draft.sourceVersion ?? 0) + 1,
  };
  const variants = generateAllVariants({ draft, targetPlatformIds: ids });
  let modified = false;
  if (previous?.draft.id === draft.id) {
    for (const [id, local] of variants) {
      const old = previous.variants.get(id);
      if (!old) continue;
      if (previous.source === source) {
        variants.set(id, old);
        modified ||= previous.modified;
      } else if (old.status === 'skipped') {
        variants.set(id, { ...local, status: 'skipped' });
        modified = true;
      } else if (old.lockedAt) {
        variants.set(id, {
          ...old,
          target: local.target,
          status: 'stale',
          issues: [
            ...old.issues.filter(issue => issue.code !== 'stale_locked_variant'),
            { level: 'warning', code: 'stale_locked_variant', message: '母稿已更新，解锁后将使用当前母稿。' },
          ],
        });
        modified = true;
      }
    }
  }
  return { source, draft, variants, modified };
}

async function cacheIdentity(draft: CanonicalDraft): Promise<string> {
  const { sourceVersion, updatedAt, ...inputs } = draft;
  const bytes = new TextEncoder().encode(JSON.stringify(inputs));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function fetchDeepSeek(url: string, init: RequestInit): Promise<Response> {
  const result = await chrome.runtime.sendMessage({
    type: 'external:fetch',
    url,
    init: {
      method: 'POST',
      headers: Object.fromEntries(new Headers(init.headers).entries()),
      body: init.body,
      timeoutMs: 45_000,
    },
  });
  if (!result?.status) throw new Error('DeepSeek did not respond');
  return new Response(result.body, { status: result.status });
}

export function usePlatformVariants(options: UsePlatformVariantsOptions) {
  const selectedPlatformKey = JSON.stringify(options.selectedPlatformIds);
  const selectedPlatformIds: string[] = useMemo(() => JSON.parse(selectedPlatformKey), [selectedPlatformKey]);
  const source = useMemo<Source>(() => ({
    id: options.draftId,
    contentType: options.contentType,
    title: options.title,
    content: options.content,
    coverImageDataUrl: options.coverImageDataUrl,
    imageDataUrls: options.imageDataUrls,
    audioDataUrl: options.audioDataUrl,
    selectedTargets: options.selectedTargets,
  }), [options.draftId, options.contentType, options.title, options.content, options.coverImageDataUrl,
    options.imageDataUrls, options.audioDataUrl, options.selectedTargets]);

  const [state, setState] = useState(() => prepareVariants(source, selectedPlatformIds));
  if (state.source !== source || state.draft.selectedPlatformIds !== selectedPlatformIds) {
    // Reconcile before rendering the gallery so a previous draft can never be confirmed.
    setState(prepareVariants(source, selectedPlatformIds, state));
  }

  const [cached, setCached] = useState<VariantCacheData | null>(null);
  useEffect(() => {
    let active = true;
    void loadVariantCache().then(value => { if (active) setCached(value); }).catch(() => {});
    return () => { active = false; };
  }, []);

  const { draft, variants, modified } = state;
  useEffect(() => {
    if (!cached || modified || selectedPlatformIds.length === 0) return;
    let active = true;
    void cacheIdentity(draft).then(identity => {
      if (!active || identity !== cached.draftId) return;
      setState(current => {
        if (current.draft !== draft || current.modified) return current;
        const restored = new Map(current.variants);
        for (const [id, variant] of Object.entries(cached.variants)) {
          if (restored.has(id) && variant.status !== 'generating') {
            restored.set(id, { ...variant, sourceVersion: draft.sourceVersion });
          }
        }
        return { ...current, variants: restored };
      });
    }).catch(() => {});
    return () => { active = false; };
  }, [cached, draft, modified, selectedPlatformIds]);

  useEffect(() => {
    if (!modified) return;
    let active = true;
    void cacheIdentity(draft).then(async identity => {
      if (!active) return;
      const settled = Array.from(variants).filter(([, variant]) => variant.status !== 'generating');
      await saveVariantCache(identity, draft.sourceVersion, Object.fromEntries(settled));
    }).catch(() => {});
    return () => { active = false; };
  }, [draft, variants, modified]);

  function triggerRegenerate(platformIds: readonly string[] = selectedPlatformIds) {
    const headers = getDeepSeekHeaders();
    if (!headers) return;
    for (const id of platformIds) {
      const existing = variants.get(id);
      const config = allPlatformConfigs.find(platform => platform.id === id);
      const context = getPlatformAIContext(id);
      if (!existing || !config || !context || existing.lockedAt ||
          existing.status === 'skipped' || existing.status === 'generating') continue;
      const pending: PlatformVariant = { ...existing, status: 'generating' };
      setState(current => {
        if (current.variants.get(id) !== existing) return current;
        return { ...current, modified: true, variants: new Map(current.variants).set(id, pending) };
      });
      void generatePlatformVariantWithAI({
        draft, platformConfig: config, platformContext: context, fetcher: fetchDeepSeek, headers,
      }).then(result => {
        setState(current => {
          if (current.variants.get(id) !== pending) return current;
          return { ...current, variants: new Map(current.variants).set(id, result) };
        });
      });
    }
  }

  function changeVariant(id: string, change: (current: PlatformVariant) => PlatformVariant) {
    setState(current => {
      const item = current.variants.get(id);
      if (!item) return current;
      return { ...current, modified: true, variants: new Map(current.variants).set(id, change(item)) };
    });
  }

  function unlockVariant(id: string) {
    changeVariant(id, item => {
      if (item.status === 'stale') return generateAllVariants({ draft, targetPlatformIds: [id] }).get(id)!;
      return { ...item, lockedAt: undefined, status: item.issues.length ? 'warning' : 'ready' };
    });
  }

  function updateVariant(id: string, updates: Partial<PlatformVariant>) {
    changeVariant(id, item => {
      if (item.lockedAt || item.status === 'skipped') return item;
      const config = allPlatformConfigs.find(platform => platform.id === id)!;
      const issues = item.issues.filter(issue => !['title_missing', 'content_too_long', 'cover_missing'].includes(issue.code));
      const result = validateVariant({ ...item, ...updates, issues, status: 'ready' }, config);
      return { ...result, status: result.status === 'blocked' ? 'blocked' : 'edited', editedAt: Date.now() };
    });
  }

  return {
    variants,
    sourceVersion: draft.sourceVersion,
    isGenerating: Array.from(variants.values()).some(item => item.status === 'generating'),
    triggerRegenerate,
    lockVariant: (id: string) => changeVariant(id, item =>
      item.status === 'generating' || item.status === 'blocked' || item.status === 'skipped'
        ? item : { ...item, status: 'locked', lockedAt: Date.now() }),
    unlockVariant,
    skipVariant: (id: string) => changeVariant(id, item => ({ ...item, status: 'skipped' })),
    unskipVariant: (id: string) => changeVariant(id, item => ({
      ...item,
      status: item.issues.some(issue => issue.code === 'stale_locked_variant') ? 'stale'
        : item.lockedAt ? 'locked' : item.issues.some(issue => issue.level === 'blocked') ? 'blocked'
        : item.issues.length ? 'warning' : 'ready',
    })),
    updateVariant,
  };
}
