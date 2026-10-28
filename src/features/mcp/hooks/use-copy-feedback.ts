import { useCallback, useEffect, useRef, useState } from 'react';

/** How long a button keeps showing "Copied". */
const FEEDBACK_MS = 1800;

export type CopyOutcome = 'copied' | 'failed';

export interface CopyFeedback {
  /** Id of the control whose text was copied last (while feedback shows). */
  copiedId: string | null;
  /** Outcome of the latest copy, for the polite live region. */
  lastOutcome: { id: string; outcome: CopyOutcome } | null;
  copy: (id: string, text: string) => void;
}

/**
 * Copies text with the async Clipboard API (available in the Tauri webview
 * during a click, no extra permission) and tracks short-lived feedback.
 */
export function useCopyFeedback(): CopyFeedback {
  const [lastOutcome, setLastOutcome] =
    useState<CopyFeedback['lastOutcome']>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    },
    []
  );

  const copy = useCallback((id: string, text: string) => {
    const settle = (outcome: CopyOutcome) => {
      setLastOutcome({ id, outcome });
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setLastOutcome(null);
      }, FEEDBACK_MS);
    };
    const clipboard = navigator.clipboard as Clipboard | undefined;
    if (clipboard === undefined) {
      settle('failed');
      return;
    }
    clipboard.writeText(text).then(
      () => settle('copied'),
      () => settle('failed')
    );
  }, []);

  return {
    copiedId: lastOutcome?.outcome === 'copied' ? lastOutcome.id : null,
    lastOutcome,
    copy
  };
}
