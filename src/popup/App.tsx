import React, { useState } from 'react';
import type { ContentType } from '@/shared/types';
import { TabSwitcher } from './components/TabSwitcher';
import { ContentEditor } from './components/ContentEditor';
import { PlatformGrid } from './components/PlatformGrid';
import { SyncStatus } from './components/SyncStatus';
import { useSyncState } from './hooks/useSyncState';
import { useDraftAutoSave, useDraftRestore, clearDraft } from './hooks/useDraft';
import { usePlatformLoginStatus } from './hooks/usePlatformLoginStatus';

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
  const { statuses: loginStatuses, refresh: refreshLogin } = usePlatformLoginStatus();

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
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-3xl mx-auto py-8 px-4">
        {/* Header */}
        <header className="mb-6">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">ContentSync</h1>
              <p className="text-sm text-gray-500 mt-1">内容同步助手 — 一键分发到所有平台</p>
            </div>
            <button
              onClick={refreshLogin}
              className="text-xs text-gray-500 hover:text-gray-700 px-3 py-1.5 border border-gray-200 rounded-lg"
            >
              刷新连接状态
            </button>
          </div>
        </header>

        {/* Content Card */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
          <TabSwitcher value={contentType} onChange={setContentType} />

          <div className="p-5 space-y-5">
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
          </div>
        </div>

        {/* Platform Card */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 mt-4 p-5">
          <PlatformGrid
            contentType={contentType}
            selected={selectedPlatforms}
            onChange={setSelectedPlatforms}
            loginStatuses={loginStatuses}
          />
        </div>

        {/* Sync Status */}
        {syncing && (
          <div className="mt-4">
            <SyncStatus statuses={statuses} />
          </div>
        )}

        {/* Footer Actions */}
        <div className="mt-4 bg-white rounded-xl shadow-sm border border-gray-200 p-4 flex items-center justify-between">
          <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoPublish}
              onChange={(e) => setAutoPublish(e.target.checked)}
              className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
            />
            开启直接发布
          </label>
          <button
            onClick={handleSync}
            disabled={syncing || selectedPlatforms.length === 0 || !content.trim()}
            className="px-6 py-2.5 bg-indigo-600 text-white text-sm font-medium rounded-lg
                       hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed
                       transition-colors shadow-sm"
          >
            {syncing ? '同步中...' : `开始同步 (${selectedPlatforms.length} 个平台)`}
          </button>
        </div>
      </div>
    </div>
  );
};
