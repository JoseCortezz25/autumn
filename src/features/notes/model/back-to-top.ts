/** Scroll distance (px) past which the back-to-top button always shows. */
export const BACK_TO_TOP_MAX_OFFSET = 600;

/** Viewports scrolled past which it shows on short windows. */
export const BACK_TO_TOP_VIEWPORTS = 1.5;

/**
 * Whether the back-to-top button shows: the note was scrolled 1.5 viewport
 * heights down, or 600px, whichever comes first.
 */
export function shouldShowBackToTop(
  scrollTop: number,
  viewportHeight: number
): boolean {
  const threshold = Math.min(
    BACK_TO_TOP_MAX_OFFSET,
    viewportHeight * BACK_TO_TOP_VIEWPORTS
  );
  return threshold > 0 && scrollTop > threshold;
}

/** Shortest and longest back-to-top animation (ms). */
export const BACK_TO_TOP_MIN_DURATION = 250;
export const BACK_TO_TOP_MAX_DURATION = 600;

/** Animation length for a distance: longer notes take a little longer. */
export function backToTopDuration(distance: number): number {
  return Math.min(
    BACK_TO_TOP_MAX_DURATION,
    BACK_TO_TOP_MIN_DURATION + Math.max(0, distance) / 20
  );
}

/**
 * Scroll position at `elapsed` ms of an animation from `from` to 0
 * (ease-out cubic). Always ends exactly at 0.
 */
export function backToTopPosition(
  from: number,
  elapsed: number,
  duration: number
): number {
  if (duration <= 0 || elapsed >= duration) {
    return 0;
  }
  const progress = Math.max(0, elapsed) / duration;
  const eased = 1 - (1 - progress) ** 3;
  return from * (1 - eased);
}
