import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { shouldShowBackToTop } from '../model/back-to-top';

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

  function scrollToTop() {
    scrollerRef.current?.scrollTo({
      top: 0,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth'
    });
  }

  return { isVisible: isEnabled && isVisible, scrollToTop };
}
