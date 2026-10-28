import { useEffect, useState } from 'react';
import { getTheme, setTheme } from '../api/theme-client';
import { DEFAULT_THEME_MODE, THEME_ATTRIBUTE } from '../model/theme-mode';
import type { ThemeMode } from '../model/theme-mode';

export interface ThemeControl {
  mode: ThemeMode;
  changeMode: (mode: ThemeMode) => void;
}

/** Loads the persisted theme and mirrors it onto `<html data-theme>`. */
export function useTheme(): ThemeControl {
  const [mode, setMode] = useState<ThemeMode>(DEFAULT_THEME_MODE);

  useEffect(() => {
    let isCancelled = false;
    getTheme()
      .then(stored => {
        if (!isCancelled) {
          setMode(stored);
        }
      })
      .catch(() => undefined);
    return () => {
      isCancelled = true;
    };
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute(THEME_ATTRIBUTE, mode);
  }, [mode]);

  function changeMode(nextMode: ThemeMode) {
    const previous = mode;
    setMode(nextMode);
    setTheme(nextMode).catch(() => setMode(previous));
  }

  return { mode, changeMode };
}
