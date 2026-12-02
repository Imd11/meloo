import React, { useRef, useState } from 'react';
import { saveDeepSeekKey } from '@/shared/deepseekAuth';
import { useI18n } from '../i18n';

export function DeepSeekKeySettings({ configured, onChange }: {
  configured: boolean;
  onChange: (configured: boolean) => void;
}) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState('');
  const [error, setError] = useState(false);

  function save(next: string) {
    try {
      saveDeepSeekKey(next);
      onChange(Boolean(next.trim()));
      dialog.current?.close();
    } catch {
      setError(true);
    }
  }

  return (
    <>
      <button type="button" className="deepseek-settings-button" onClick={() => dialog.current?.showModal()}>
        DeepSeek API Key
      </button>
      <dialog ref={dialog} className="deepseek-settings" aria-labelledby="deepseek-label"
        onClose={() => { setValue(''); setError(false); }}>
        <form onSubmit={(event) => { event.preventDefault(); if (value.trim()) save(value); }}>
          <label id="deepseek-label" htmlFor="deepseek-key">DeepSeek API Key</label>
          <p>{t('deepseek.keyHint')}</p>
          <input id="deepseek-key" type="password" autoComplete="off" spellCheck={false}
            aria-label="DeepSeek API Key" placeholder={configured ? t('deepseek.replaceKey') : 'sk-…'}
            value={value} onChange={(event) => setValue(event.target.value)} />
          {error && <p role="alert">{t('deepseek.storageError')}</p>}
          <div className="deepseek-actions">
            {configured && <button type="button" onClick={() => save('')}>{t('deepseek.removeKey')}</button>}
            <button type="button" onClick={() => dialog.current?.close()}>{t('fileTree.cancel')}</button>
            <button type="submit" disabled={!value.trim()}>{t('deepseek.saveKey')}</button>
          </div>
        </form>
      </dialog>
    </>
  );
}
