import React, { useState } from 'react';
import type { ContentType } from '@/shared/types';
import { TabSwitcher } from './components/TabSwitcher';
import { ContentEditor } from './components/ContentEditor';
import { PlatformGrid } from './components/PlatformGrid';
import { SyncStatus } from './components/SyncStatus';
import { useSyncState } from './hooks/useSyncState';
import { useDraftAutoSave, useDraftRestore, clearDraft } from './hooks/useDraft';

export const App: React.FC = () => {
  const [contentType, setContentType] = useState<ContentType>('post');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [imageDataUrls, setImageDataUrls] = useState<string[]>([]);
  const [audioDataUrl, setAudioDataUrl] = useState<string | undefined>();
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>([]);
  const [autoPublish, setAutoPublish] = useState(false);

  useDraftAutoSave({
    contentType,
    title,
    content,
    imageDataUrls,
    audioDataUrl,
    selectedPlatformIds: selectedPlatforms,
  });

  useDraftRestore({
    setContentType,
    setTitle,
    setContent,
    setImageDataUrls,
    setAudioDataUrl,
    setSelectedPlatforms,
  });

  const { syncing, statuses, startSync } = useSyncState();

  const handleSync = () => {
    startSync({
      id: crypto.randomUUID(),
      contentType,
      title: title || undefined,
      content,
      imageDataUrls,
      audioDataUrl,
      platformIds: selectedPlatforms,
      autoPublish,
    });
    void clearDraft();
  };

  return (
    <div className="flex flex-col h-full bg-white">
      <header className="px-4 pt-3 pb-2 border-b border-gray-100">
        <h1 className="text-base font-semibold text-gray-900">ContentSync</h1>
      </header>

      <TabSwitcher value={contentType} onChange={setContentType} />

      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        <ContentEditor
          contentType={contentType}
          title={title}
          onTitleChange={setTitle}
          content={content}
          onContentChange={setContent}
          imageDataUrls={imageDataUrls}
          onImagesChange={setImageDataUrls}
          audioDataUrl={audioDataUrl}
          onAudioChange={setAudioDataUrl}
        />

        <PlatformGrid
          contentType={contentType}
          selected={selectedPlatforms}
          onChange={setSelectedPlatforms}
        />

        {syncing && <SyncStatus statuses={statuses} />}
      </div>

      <footer className="px-4 py-3 border-t border-gray-100 flex items-center justify-between">
        <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
          <input
            type="checkbox"
            checked={autoPublish}
            onChange={(e) => setAutoPublish(e.target.checked)}
            className="rounded border-gray-300"
          />
          开启直接发布
        </label>
        <button
          onClick={handleSync}
          disabled={syncing || selectedPlatforms.length === 0 || !content.trim()}
          className="px-5 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg
                     hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed
                     transition-colors"
        >
          {syncing ? '同步中...' : '开始同步'}
        </button>
      </footer>
    </div>
  );
};
