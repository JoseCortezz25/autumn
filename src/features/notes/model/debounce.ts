export interface DebouncedAction {
  /** (Re)starts the timer. */
  schedule: () => void;
  /** Runs the action now if a call is pending. */
  flush: () => void;
  cancel: () => void;
  isPending: () => boolean;
}

export function createDebouncedAction(
  action: () => void,
  delayMs: number
): DebouncedAction {
  let timer: ReturnType<typeof setTimeout> | null = null;

  function cancel() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  return {
    schedule() {
      cancel();
      timer = setTimeout(() => {
        timer = null;
        action();
      }, delayMs);
    },
    flush() {
      if (timer !== null) {
        cancel();
        action();
      }
    },
    cancel,
    isPending: () => timer !== null
  };
}
