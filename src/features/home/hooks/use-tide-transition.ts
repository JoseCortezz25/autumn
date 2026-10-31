import { useCallback, useRef, useState } from 'react';

export interface TideRun {
  id: number;
  /** The work behind the tide (note creation) finished. */
  isSettled: boolean;
}

export interface TideTransitionControl {
  run: TideRun | null;
  /** Starts a tide; pass its id to `settle`. */
  start: () => number;
  /**
   * The work finished: `reveal` (open the note, or show the error) runs as
   * soon as the area is covered, right away if it already is or the tide
   * was skipped, so the animation never adds waiting.
   */
  settle: (runId: number, reveal: () => void) => void;
  handleCovered: () => void;
  handleFinished: () => void;
}

/** Coordinates the Home → New note tide with the note creation it hides. */
export function useTideTransition(): TideTransitionControl {
  const [run, setRun] = useState<TideRun | null>(null);
  const currentIdRef = useRef(0);
  const isCoveredRef = useRef(true);
  const pendingRevealRef = useRef<(() => void) | null>(null);

  const start = useCallback(() => {
    currentIdRef.current += 1;
    const id = currentIdRef.current;
    isCoveredRef.current = false;
    pendingRevealRef.current = null;
    setRun({ id, isSettled: false });
    return id;
  }, []);

  const settle = useCallback((runId: number, reveal: () => void) => {
    if (runId !== currentIdRef.current || isCoveredRef.current) {
      reveal();
    } else {
      pendingRevealRef.current = reveal;
    }
    setRun(current =>
      current && current.id === runId
        ? { ...current, isSettled: true }
        : current
    );
  }, []);

  const handleCovered = useCallback(() => {
    isCoveredRef.current = true;
    const reveal = pendingRevealRef.current;
    pendingRevealRef.current = null;
    reveal?.();
  }, []);

  const handleFinished = useCallback(() => {
    handleCovered();
    setRun(null);
  }, [handleCovered]);

  return { run, start, settle, handleCovered, handleFinished };
}
