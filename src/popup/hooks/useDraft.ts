import { useEffect, useRef } from 'react';
import type { ContentType, DraftContent, PlatformTargetSelection } from '@/shared/types';
import { saveDraft, loadDraft, clearDraft } from '@/shared/storage';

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

export const useDraftRestore = (
  setters: {
    setContentType: (v: ContentType) => void;
    setTitle: (v: string) => void;
    setContent: (v: string) => void;
    setCoverImageDataUrl: (v: string | undefined) => void;
    setImageDataUrls: (v: string[]) => void;
    setAudioDataUrl: (v: string | undefined) => void;
    setSelectedPlatforms: (v: string[], contentType: ContentType) => void;
    setSelectedTargets: (v: Record<string, PlatformTargetSelection>, contentType: ContentType) => void;
  }
): void => {
  useEffect(() => {
    void loadDraft().then((draft) => {
      if (!draft) return;
      setters.setContentType(draft.contentType);
      setters.setTitle(draft.title ?? '');
      setters.setContent(draft.content);
      setters.setCoverImageDataUrl(draft.coverImageDataUrl);
      setters.setImageDataUrls([...draft.imageDataUrls]);
      setters.setAudioDataUrl(draft.audioDataUrl);
      setters.setSelectedPlatforms([...draft.selectedPlatformIds], draft.contentType);
      setters.setSelectedTargets({ ...(draft.selectedTargets ?? {}) }, draft.contentType);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
};

export { clearDraft };
