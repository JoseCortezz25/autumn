import { vi } from 'vitest';

/** Drives the stubbed `ResizeObserver`s of a test. */
export interface ResizeObserverStub {
  /** Reports a size change of `element` to its observers. */
  resize: (element: Element) => void;
  isObserved: (element: Element) => boolean;
}

/**
 * Replaces `ResizeObserver` with one the test fires (happy-dom has no
 * layout). Used by tests only; `vi.unstubAllGlobals` restores it.
 */
export function stubResizeObserver(): ResizeObserverStub {
  const observers = new Set<FakeResizeObserver>();

  class FakeResizeObserver implements ResizeObserver {
    readonly targets = new Set<Element>();

    constructor(private readonly callback: ResizeObserverCallback) {
      observers.add(this);
    }

    observe(target: Element): void {
      this.targets.add(target);
    }

    unobserve(target: Element): void {
      this.targets.delete(target);
    }

    disconnect(): void {
      this.targets.clear();
    }

    notify(): void {
      this.callback([], this);
    }
  }

  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  const observing = (element: Element) =>
    [...observers].filter(observer => observer.targets.has(element));
  return {
    resize: element => observing(element).forEach(each => each.notify()),
    isObserved: element => observing(element).length > 0
  };
}
