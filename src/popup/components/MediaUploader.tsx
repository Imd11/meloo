import React, { useRef } from 'react';

interface MediaUploaderProps {
  type: 'image' | 'audio';
  dataUrls: string[];
  onChange: (urls: string[]) => void;
  maxCount: number;
}

export const MediaUploader: React.FC<MediaUploaderProps> = ({
  type,
  dataUrls,
  onChange,
  maxCount,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    const remaining = maxCount - dataUrls.length;
    const toProcess = files.slice(0, remaining);

    const promises = toProcess.map(
      (file) =>
        new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.readAsDataURL(file);
        })
    );

    void Promise.all(promises).then((newUrls) => {
      onChange([...dataUrls, ...newUrls]);
    });

    if (inputRef.current) inputRef.current.value = '';
  };

  const removeFile = (index: number) => {
    onChange(dataUrls.filter((_, i) => i !== index));
  };

  const accept = type === 'image' ? 'image/*' : 'audio/*';
  const label = type === 'image' ? '添加图片' : '添加音频';

  return (
    <div className="space-y-2">
      {dataUrls.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {dataUrls.map((url, i) => (
            <div key={i} className="relative group">
              {type === 'image' ? (
                <img src={url} alt="" className="w-16 h-16 object-cover rounded border" />
              ) : (
                <div className="w-16 h-16 bg-gray-100 rounded border flex items-center justify-center text-xs text-gray-500">
                  音频
                </div>
              )}
              <button
                onClick={() => removeFile(i)}
                className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-white rounded-full
                           text-xs flex items-center justify-center opacity-0 group-hover:opacity-100
                           transition-opacity"
              >
                x
              </button>
            </div>
          ))}
        </div>
      )}

      {dataUrls.length < maxCount && (
        <button
          onClick={() => inputRef.current?.click()}
          className="text-sm text-indigo-600 hover:text-indigo-700"
        >
          + {label} ({dataUrls.length}/{maxCount})
        </button>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={maxCount > 1}
        onChange={handleFiles}
        className="hidden"
      />
    </div>
  );
};
