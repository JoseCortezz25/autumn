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
