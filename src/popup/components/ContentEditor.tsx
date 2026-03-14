import React from 'react';
import type { ContentType } from '@/shared/types';
import { MediaUploader } from './MediaUploader';

interface ContentEditorProps {
  contentType: ContentType;
  title: string;
  onTitleChange: (v: string) => void;
  content: string;
  onContentChange: (v: string) => void;
  imageDataUrls: string[];
  onImagesChange: (v: string[]) => void;
  audioDataUrl?: string;
  onAudioChange: (v: string | undefined) => void;
}

export const ContentEditor: React.FC<ContentEditorProps> = ({
  contentType,
  title,
  onTitleChange,
  content,
  onContentChange,
  imageDataUrls,
  onImagesChange,
  audioDataUrl,
  onAudioChange,
}) => {
  const showTitle = contentType === 'article' || contentType === 'podcast';

  return (
    <div className="space-y-2">
      {showTitle && (
        <input
          type="text"
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
          placeholder="输入标题"
          className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm
                     focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
        />
      )}

      <textarea
        value={content}
        onChange={(e) => onContentChange(e.target.value)}
        placeholder={contentType === 'article' ? '输入文章正文...' : '输入内容...'}
        rows={contentType === 'article' ? 8 : 4}
        className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm resize-none
                   focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
      />

      <div className="flex gap-2">
        {contentType !== 'podcast' && (
          <MediaUploader
            type="image"
            dataUrls={imageDataUrls}
            onChange={onImagesChange}
            maxCount={9}
          />
        )}
        {contentType === 'podcast' && (
          <MediaUploader
            type="audio"
            dataUrls={audioDataUrl ? [audioDataUrl] : []}
            onChange={(urls) => onAudioChange(urls[0])}
            maxCount={1}
          />
        )}
      </div>
    </div>
  );
};
