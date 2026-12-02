import { useEffect, useRef, useState } from 'react';
import type { ContentType, DraftContent, PlatformTargetSelection } from '@/shared/types';
import { saveDraft, loadDraft, clearDraft } from '@/shared/storage';

import { allPlatformConfigs } from '@/platforms/configs';
import { HIDDEN_PLATFORM_IDS } from './usePlatforms';

interface DraftState {
  contentType: ContentType;
  title: string;
  content: string;
  coverImageDataUrl?: string;
  imageDataUrls: string[];
  audioDataUrl?: string;
  selectedPlatformIds: string[];
  selectedTargets: Record<string, PlatformTargetSelection>;
  enabled?: boolean;
}

export const useDraftAutoSave = (state: DraftState): void => {
  const timerRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    if (state.enabled === false) return;
    if (timerRef.current) clearTimeout(timerRef.current);

    timerRef.current = setTimeout(() => {
      if (
        state.content.trim() ||
        state.title.trim() ||
        state.coverImageDataUrl ||
        state.imageDataUrls.length > 0 ||
        state.audioDataUrl
      ) {
        void saveDraft({
          ...state,
          savedAt: Date.now(),
        });
      }
    }, 1000);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [state.contentType, state.title, state.content, state.coverImageDataUrl, state.imageDataUrls, state.audioDataUrl, state.selectedPlatformIds, state.selectedTargets, state.enabled]);
};

const legacyPlatformIds: Record<string, { post: string; article: string }> = {
  zsxq: { post: 'zsxq-post', article: 'zsxq-article' },
  baijiahao: { post: 'baijiahao-post', article: 'baijiahao-article' },
  substack: { post: 'substack-note', article: 'substack-article' },
};

export const normalizeDraftPlatforms = (draft: DraftContent): DraftContent => {
  const format = draft.contentType === 'post' ? 'post' : 'article';
  const visibleIds = new Set(allPlatformConfigs.map((platform) => platform.id)
    .filter((id) => !HIDDEN_PLATFORM_IDS.has(id)));
  const normalizeId = (id: string) => legacyPlatformIds[id]?.[format] ?? id;
  const selectedPlatformIds = [...new Set((draft.selectedPlatformIds ?? []).map(normalizeId)
    .filter((id) => visibleIds.has(id)))];
  const selectedTargets = Object.fromEntries(Object.entries(draft.selectedTargets ?? {})
    .map(([id, target]) => [normalizeId(id), target] as const)
    .filter(([id]) => selectedPlatformIds.includes(id)));

  return { ...draft, selectedPlatformIds, selectedTargets };
};

export const useDraftRestore = (
  enabled: boolean,
  restore: (draft: DraftContent | null) => void,
): boolean => {
  const [ready, setReady] = useState(false);
  const restoreRef = useRef(restore);
  restoreRef.current = restore;

  useEffect(() => {
    if (!enabled) {
      setReady(false);
      return;
    }
    let cancelled = false;
    void loadDraft().then((draft) => {
      if (!cancelled) restoreRef.current(draft ? normalizeDraftPlatforms(draft) : null);
    }).catch((error) => {
      console.warn('Could not restore the browser draft', error);
    }).finally(() => {
      if (!cancelled) setReady(true);
    });
    return () => { cancelled = true; };
  }, [enabled]);

  return ready;
};

export { clearDraft };
