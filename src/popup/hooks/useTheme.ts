import { useState, useEffect } from 'react';

export type ThemeMode = 'system' | 'light' | 'night' | 'sunny' | 'moonlight' | 'rainy';
export type EffectiveThemeMode = Exclude<ThemeMode, 'system'>;

const STORAGE_KEY = 'cs_theme';

const normalizeStoredMode = (value: string | null): ThemeMode => {
  if (value === 'dark') return 'night';
  if (
    value === 'system' ||
    value === 'light' ||
    value === 'night' ||
    value === 'sunny' ||
    value === 'moonlight' ||
    value === 'rainy'
  ) {
    return value;
  }
  return 'system';
};

export const resolveThemeMode = (mode: ThemeMode): EffectiveThemeMode => {
  if (mode !== 'system') return mode;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'light';
};

const getColorScheme = (mode: EffectiveThemeMode): 'light' | 'dark' =>
  mode === 'light' || mode === 'sunny' || mode === 'rainy' ? 'light' : 'dark';

const applyTheme = (mode: ThemeMode) => {
  const root = document.documentElement;
  const effective = resolveThemeMode(mode);
  root.setAttribute('data-theme', effective);
  root.setAttribute('data-theme-mode', mode);
  root.style.colorScheme = getColorScheme(effective);
};

export const useTheme = () => {
  const [mode, setMode] = useState<ThemeMode>(
    () => normalizeStoredMode(localStorage.getItem(STORAGE_KEY))
  );

  // Apply on mount + mode change
  useEffect(() => {
    applyTheme(mode);
    localStorage.setItem(STORAGE_KEY, mode);
  }, [mode]);

  // Re-apply when system preference changes (only relevant in 'system' mode)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => { if (mode === 'system') applyTheme('system'); };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [mode]);

  return { mode, setMode };
};
