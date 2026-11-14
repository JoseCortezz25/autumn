import { useState } from 'react';
import {
  acceptCallPrompt,
  dismissCallPrompt
} from '../api/call-detection-client';

export interface CallPromptControl {
  isPending: boolean;
  hasFailed: boolean;
  /** Records the call in a new meeting titled `title`. */
  record: (title: string) => void;
  dismiss: () => void;
}

/**
 * Prompt window actions. Rust hides the window on both actions; a failed
 * "Record" stays visible with an error so the user can retry or dismiss.
 */
export function useCallPrompt(): CallPromptControl {
  const [isPending, setIsPending] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  function record(title: string) {
    if (isPending) {
      return;
    }
    setIsPending(true);
    setHasFailed(false);
    acceptCallPrompt(title)
      .catch(() => setHasFailed(true))
      .finally(() => setIsPending(false));
  }

  function dismiss() {
    setHasFailed(false);
    void dismissCallPrompt().catch(() => undefined);
  }

  return { isPending, hasFailed, record, dismiss };
}
