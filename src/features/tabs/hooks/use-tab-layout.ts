import { useEffect, useReducer } from 'react';
import {
  readTabLayout,
  reduceTabLayout,
  writeTabLayout
} from '../model/tab-layout';
import type { TabLayout, TabLayoutAction } from '../model/tab-layout';

function safeLocalStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export interface TabLayoutControl {
  layout: TabLayout;
  dispatch: (action: TabLayoutAction) => void;
}

/**
 * Open tabs and the split pair (presentation state), restored from and saved
 * to this device's localStorage. Note ids that no longer exist are dropped by
 * the shell (`keepNotes`) once the note list is known.
 */
export function useTabLayout(): TabLayoutControl {
  const [layout, dispatch] = useReducer(reduceTabLayout, undefined, () =>
    readTabLayout(safeLocalStorage())
  );

  useEffect(() => {
    writeTabLayout(safeLocalStorage(), layout);
  }, [layout]);

  return { layout, dispatch };
}
