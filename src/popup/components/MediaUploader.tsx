import React, { useRef } from 'react';
import { useI18n } from '../i18n';

interface MediaUploaderProps {
  type: 'image' | 'audio';
  dataUrls: string[];
  onChange: (urls: string[]) => void;
  maxCount: number;
  emptyLabel?: string;
}

export const MediaUploader: React.FC<MediaUploaderProps> = ({
  type, dataUrls, onChange, maxCount, emptyLabel,
}) => {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    const remaining = maxCount - dataUrls.length;
    const promises = files.slice(0, remaining).map(
      (file) => new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.readAsDataURL(file);
      })
    );
    void Promise.all(promises).then((newUrls) => onChange([...dataUrls, ...newUrls]));
    if (inputRef.current) inputRef.current.value = '';
  };

  const removeFile = (index: number) => onChange(dataUrls.filter((_, i) => i !== index));

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      {dataUrls.map((url, i) => (
        <div key={i} style={{ position: 'relative' }}
          onMouseEnter={(e) => {
            const btn = e.currentTarget.querySelector<HTMLButtonElement>('.rm-btn');
            if (btn) btn.style.opacity = '1';
          }}
          onMouseLeave={(e) => {
            const btn = e.currentTarget.querySelector<HTMLButtonElement>('.rm-btn');
            if (btn) btn.style.opacity = '0';
          }}
        >
          {type === 'image' ? (
            <img src={url} alt="" style={{
              width: 44, height: 44, objectFit: 'cover', borderRadius: 6,
              border: '1px solid var(--c-border)',
            }} />
          ) : (
            <div style={{
              width: 44, height: 44, borderRadius: 6, display: 'flex',
              alignItems: 'center', justifyContent: 'center', fontSize: 18,
              background: 'var(--c-elevated)', border: '1px solid var(--c-border)',
              color: 'var(--c-fg-muted)',
            }}>♪</div>
          )}
          <button
            className="rm-btn"
            onClick={() => removeFile(i)}
            style={{
              position: 'absolute', top: -5, right: -5, width: 16, height: 16,
              borderRadius: '50%', border: 'none', cursor: 'pointer',
              background: 'var(--c-danger)', color: '#fff',
              fontSize: 10, display: 'flex', alignItems: 'center',
              justifyContent: 'center', opacity: 0, transition: 'opacity .15s',
            }}
          >×</button>
        </div>
      ))}

      {dataUrls.length < maxCount && (
        <button
          onClick={() => inputRef.current?.click()}
          title={emptyLabel ?? (type === 'image' ? `${t('editor.images')} (${dataUrls.length}/${maxCount})` : 'Audio')}
          style={{
            width: 44, height: 44, borderRadius: 6, border: '1.5px dashed var(--c-border)',
            background: 'transparent', cursor: 'pointer', display: 'flex',
            alignItems: 'center', justifyContent: 'center',
            color: 'var(--c-fg-muted)', transition: 'border-color .15s, color .15s',
          }}
          onMouseEnter={(e) => {
            (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--c-fg-muted)';
            (e.currentTarget as HTMLButtonElement).style.color = 'var(--c-fg)';
          }}
          onMouseLeave={(e) => {
            (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--c-border)';
            (e.currentTarget as HTMLButtonElement).style.color = 'var(--c-fg-muted)';
          }}
        >
          {type === 'image' ? (
            emptyLabel ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                  <path d="M2 3.5A1.5 1.5 0 013.5 2h9A1.5 1.5 0 0114 3.5v9A1.5 1.5 0 0112.5 14h-9A1.5 1.5 0 012 12.5v-9zM3.5 3a.5.5 0 00-.5.5v9a.5.5 0 00.5.5h9a.5.5 0 00.5-.5v-9a.5.5 0 00-.5-.5h-9zM5.25 6a.75.75 0 100-1.5.75.75 0 000 1.5zm2.25 3l1.5-2 2 2.5H4l2-2.5 1.5 2z"/>
                </svg>
                <span style={{ fontSize: 9, lineHeight: 1.1 }}>{emptyLabel}</span>
              </div>
            ) : (
              <svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor">
                <path d="M2 3.5A1.5 1.5 0 013.5 2h9A1.5 1.5 0 0114 3.5v9A1.5 1.5 0 0112.5 14h-9A1.5 1.5 0 012 12.5v-9zM3.5 3a.5.5 0 00-.5.5v9a.5.5 0 00.5.5h9a.5.5 0 00.5-.5v-9a.5.5 0 00-.5-.5h-9zM5.25 6a.75.75 0 100-1.5.75.75 0 000 1.5zm2.25 3l1.5-2 2 2.5H4l2-2.5 1.5 2z"/>
              </svg>
            )
          ) : (
            <svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor">
              <path d="M8 1a.75.75 0 01.75.75v6.5a.75.75 0 01-1.5 0v-6.5A.75.75 0 018 1zM5.5 4.75a.75.75 0 00-1.5 0v2a4 4 0 008 0v-2a.75.75 0 00-1.5 0v2a2.5 2.5 0 01-5 0v-2z"/>
            </svg>
          )}
        </button>
      )}

      <input ref={inputRef} type="file" accept={type === 'image' ? 'image/*' : 'audio/*'}
        multiple={maxCount > 1} onChange={handleFiles} style={{ display: 'none' }} />
    </div>
  );
};
