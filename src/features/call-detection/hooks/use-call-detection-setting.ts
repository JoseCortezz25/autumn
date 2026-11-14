import { useEffect, useState } from 'react';
import {
  getCallDetection,
  setCallDetection
} from '../api/call-detection-client';

export interface CallDetectionSettingControl {
  isEnabled: boolean;
  changeEnabled: (isEnabled: boolean) => void;
}

/** Detection is on by default; Rust owns the persisted value. */
const DEFAULT_IS_ENABLED = true;

/** Loads the persisted preference; changes are optimistic with rollback. */
export function useCallDetectionSetting(): CallDetectionSettingControl {
  const [isEnabled, setIsEnabled] = useState(DEFAULT_IS_ENABLED);

  useEffect(() => {
    let isCancelled = false;
    getCallDetection()
      .then(stored => {
        if (!isCancelled) {
          setIsEnabled(stored);
        }
      })
      .catch(() => undefined);
    return () => {
      isCancelled = true;
    };
  }, []);

  function changeEnabled(nextIsEnabled: boolean) {
    const previous = isEnabled;
    setIsEnabled(nextIsEnabled);
    setCallDetection(nextIsEnabled).catch(() => setIsEnabled(previous));
  }

  return { isEnabled, changeEnabled };
}
