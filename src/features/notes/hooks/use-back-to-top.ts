import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import {
  backToTopDuration,
  backToTopPosition,
  shouldShowBackToTop
} from '../model/back-to-top';

export interface BackToTop {
  isVisible: boolean;
  /** Scrolls the container to its top (instantly under reduced motion). */
  scrollToTop: () => void;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Tracks whether `scrollerRef` is scrolled far enough down to offer a
 * back-to-top button. One passive listener, throttled to one check per
 * frame; state changes only when the answer flips. `resetKey` (the note id)
 * re-checks when the content changes under the same container.
 */
export function useBackToTop(
  scrollerRef: RefObject<HTMLElement | null>,
  isEnabled: boolean,
  resetKey: string
): BackToTop {
  const [isVisible, setIsVisible] = useState(false);
  const isVisibleRef = useRef(false);
  const cancelScrollRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!isEnabled || !scroller) {
      return undefined;
    }
    let frame = 0;
    const check = () => {
      frame = 0;
      const next = shouldShowBackToTop(
        scroller.scrollTop,
        scroller.clientHeight
      );
      if (next !== isVisibleRef.current) {
        isVisibleRef.current = next;
        setIsVisible(next);
      }
    };
    const handleScroll = () => {
      if (frame === 0) {
        frame = requestAnimationFrame(check);
      }
    };
    check();
    scroller.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', handleScroll);
      if (frame !== 0) {
        cancelAnimationFrame(frame);
      }
    };
  }, [scrollerRef, isEnabled, resetKey]);

  // Cancel a running animation on unmount.
  useEffect(() => () => cancelScrollRef.current?.(), []);

  /**
   * Own animation instead of `scrollTo({ behavior: 'smooth' })`: CodeMirror
   * measures lines as they scroll into view and corrects `scrollTop`, which
   * interrupts a native smooth scroll halfway (it stopped at a heading).
   * Each frame writes an absolute position, and the animation only ends
   * once the container stays at 0. Wheel, touch or keys hand control back.
   */
  function scrollToTop() {
    const scroller = scrollerRef.current;
    if (!scroller) {
      return;
    }
    cancelScrollRef.current?.();
    if (prefersReducedMotion()) {
      scroller.scrollTop = 0;
      return;
    }
    const from = scroller.scrollTop;
    const duration = backToTopDuration(from);
    const start = performance.now();
    let frame = 0;
    let settledFrames = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener('wheel', stop);
      scroller.removeEventListener('touchstart', stop);
      window.removeEventListener('keydown', stop, { capture: true });
      cancelScrollRef.current = null;
    };
    const step = (now: number) => {
      const target = backToTopPosition(from, now - start, duration);
      scroller.scrollTop = target;
      if (target === 0) {
        // Late measurements can push the content down again: hold the top
        // until it is stable for a few frames.
        settledFrames = scroller.scrollTop === 0 ? settledFrames + 1 : 0;
        if (settledFrames >= 3 || now - start > duration + 1000) {
          stop();
          return;
        }
      }
      frame = requestAnimationFrame(step);
    };
    scroller.addEventListener('wheel', stop, { passive: true });
    scroller.addEventListener('touchstart', stop, { passive: true });
    window.addEventListener('keydown', stop, { capture: true });
    cancelScrollRef.current = stop;
    frame = requestAnimationFrame(step);
  }

  return { isVisible: isEnabled && isVisible, scrollToTop };
}
