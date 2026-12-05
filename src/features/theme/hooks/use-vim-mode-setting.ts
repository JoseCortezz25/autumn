import { useEffect, useRef, useState } from 'react';
import { getVimModeSetting, setVimModeSetting } from '../api/theme-client';

export interface VimModeSettingControl {
  setting: boolean;
  changeSetting: (setting: boolean) => void;
}

/** Serializes optimistic changes so rapid toggles cannot persist out of order. */
export function useVimModeSetting(): VimModeSettingControl {
  const [setting, setSetting] = useState(false);
  const generation = useRef(0);
  const confirmed = useRef(false);
  const pending = useRef<Promise<void>>(Promise.resolve());
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    const initialGeneration = generation.current;
    getVimModeSetting()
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

  function changeSetting(next: boolean) {
    const currentGeneration = ++generation.current;
    setSetting(next);
    pending.current = pending.current.then(async () => {
      try {
        confirmed.current = await setVimModeSetting(next);
      } catch {
        if (mounted.current && generation.current === currentGeneration) {
          setSetting(confirmed.current);
        }
      }
    });
  }
  return { setting, changeSetting };
}
