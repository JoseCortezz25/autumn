import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getTransparencySetting,
  setTransparencySetting
} from '../api/theme-client';
import {
  DEFAULT_TRANSPARENCY_SETTING,
  TRANSPARENCY_ATTRIBUTE,
  TRANSPARENCY_INTENSITY_ATTRIBUTE
} from '../model/transparency';
import type {
  TransparencyIntensity,
  TransparencySetting
} from '../model/transparency';

export interface TransparencyControl {
  setting: TransparencySetting;
  setEnabled: (enabled: boolean) => void;
  setIntensity: (intensity: TransparencyIntensity) => void;
}

/** Mirrors the persisted transparency preference onto `<html data-*>` tokens. */
export function useTransparencySetting(): TransparencyControl {
  const [setting, setSetting] = useState<TransparencySetting>(
    DEFAULT_TRANSPARENCY_SETTING
  );
  const generation = useRef(0);
  const settingRef = useRef<TransparencySetting>(DEFAULT_TRANSPARENCY_SETTING);
  const confirmed = useRef<TransparencySetting>(DEFAULT_TRANSPARENCY_SETTING);
  const pending = useRef<Promise<void>>(Promise.resolve());
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    const initialGeneration = generation.current;
    getTransparencySetting()
      .then(stored => {
        if (mounted.current && generation.current === initialGeneration) {
          confirmed.current = stored;
          settingRef.current = stored;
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

  const updateSetting = useCallback((patch: Partial<TransparencySetting>) => {
    const currentGeneration = ++generation.current;
    const next: TransparencySetting = { ...settingRef.current, ...patch };
    settingRef.current = next;
    setSetting(next);
    pending.current = pending.current.then(async () => {
      try {
        confirmed.current = await setTransparencySetting(next);
      } catch {
        if (mounted.current && generation.current === currentGeneration) {
          settingRef.current = confirmed.current;
          setSetting(confirmed.current);
        }
      }
    });
  }, []);

  const setEnabled = useCallback(
    (enabled: boolean) => {
      updateSetting({ enabled });
    },
    [updateSetting]
  );

  const setIntensity = useCallback(
    (intensity: TransparencyIntensity) => {
      updateSetting({ intensity });
    },
    [updateSetting]
  );

  return { setting, setEnabled, setIntensity };
}
