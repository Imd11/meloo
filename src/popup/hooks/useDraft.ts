import { useEffect, useRef } from 'react';
import type { ContentType, DraftContent } from '@/shared/types';
import { saveDraft, loadDraft, clearDraft } from '@/shared/storage';

interface DraftState {
  contentType: ContentType;
  title: string;
  content: string;
  imageDataUrls: string[];
  audioDataUrl?: string;
  selectedPlatformIds: string[];
}

export const useDraftAutoSave = (state: DraftState): void => {
  const timerRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);

    timerRef.current = setTimeout(() => {
      if (state.content.trim() || state.title.trim()) {
        void saveDraft({
          ...state,
          savedAt: Date.now(),
        });
      }
    }, 1000);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [state.contentType, state.title, state.content, state.imageDataUrls, state.audioDataUrl, state.selectedPlatformIds]);
};

export const useDraftRestore = (
  setters: {
    setContentType: (v: ContentType) => void;
    setTitle: (v: string) => void;
    setContent: (v: string) => void;
    setImageDataUrls: (v: string[]) => void;
    setAudioDataUrl: (v: string | undefined) => void;
    setSelectedPlatforms: (v: string[]) => void;
  }
): void => {
  useEffect(() => {
    void loadDraft().then((draft) => {
      if (!draft) return;
      setters.setContentType(draft.contentType);
      setters.setTitle(draft.title ?? '');
      setters.setContent(draft.content);
      setters.setImageDataUrls([...draft.imageDataUrls]);
      setters.setAudioDataUrl(draft.audioDataUrl);
      setters.setSelectedPlatforms([...draft.selectedPlatformIds]);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
};

export { clearDraft };
