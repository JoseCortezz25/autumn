import { useEffect, useRef, useState } from 'react';
import {
  getTransparencySetting,
  setTransparencySetting
} from '../api/theme-client';
import {
  DEFAULT_TRANSPARENCY_SETTING,
  TRANSPARENCY_ATTRIBUTE,
  TRANSPARENCY_INTENSITY_ATTRIBUTE
} from '../model/transparency';
import type { TransparencySetting } from '../model/transparency';

export interface TransparencyControl {
  setting: TransparencySetting;
  changeSetting: (setting: TransparencySetting) => void;
}

/** Mirrors the persisted transparency preference onto `<html data-*>` tokens. */
export function useTransparencySetting(): TransparencyControl {
  const [setting, setSetting] = useState<TransparencySetting>(
    DEFAULT_TRANSPARENCY_SETTING
  );
  const generation = useRef(0);
  const confirmed = useRef(DEFAULT_TRANSPARENCY_SETTING);
  const pending = useRef<Promise<void>>(Promise.resolve());
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    const initialGeneration = generation.current;
    getTransparencySetting()
      .then(stored => {
        if (mounted.current && generation.current === initialGeneration) {
          confirmed.current = stored;
          setSetting(stored);
        }
      })
      .catch(() => undefined);
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute(TRANSPARENCY_ATTRIBUTE, setting.enabled ? 'on' : 'off');
    root.setAttribute(TRANSPARENCY_INTENSITY_ATTRIBUTE, setting.intensity);
  }, [setting]);

  function changeSetting(next: TransparencySetting) {
    const currentGeneration = ++generation.current;
    setSetting(next);
    pending.current = pending.current.then(async () => {
      try {
        confirmed.current = await setTransparencySetting(next);
      } catch {
        if (mounted.current && generation.current === currentGeneration) {
          setSetting(confirmed.current);
        }
      }
    });
  }

  return { setting, changeSetting };
}
