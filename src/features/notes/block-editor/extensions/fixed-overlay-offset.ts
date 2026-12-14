/**
 * Where `position: fixed` coordinates start for the editor's floating
 * elements (handles, toolbar, link field). They are placed from
 * `getBoundingClientRect`, so normally at the viewport's corner. Older
 * WebKit (Safari before 18.4, WebKitGTK before 2.50) makes a size container
 * (`container: workspace`) the containing block of fixed descendants: there
 * the coordinates start at the note pane, and every overlay would land
 * shifted by the sidebar and the title bar (CSSWG #10544 removed this).
 *
 * The overlays stay in the editor's DOM (their styles are scoped to it); an
 * invisible fixed element at `top: 0; left: 0` tells where that is.
 */

export const FIXED_OVERLAY_PROBE_CLASS = 'block-editor__overlay-probe';

export interface FixedOverlayOffset {
  top: number;
  left: number;
}

export interface FixedOverlayProbe {
  /** Viewport position of the fixed origin: subtract it from viewport coordinates. */
  offset: () => FixedOverlayOffset;
  destroy: () => void;
}

/** Adds a probe to `container`, the element that holds the overlays. */
export function createFixedOverlayProbe(
  container: HTMLElement
): FixedOverlayProbe {
  const probe = container.ownerDocument.createElement('div');
  probe.className = FIXED_OVERLAY_PROBE_CLASS;
  probe.setAttribute('aria-hidden', 'true');
  // Through the CSSOM: the CSP blocks `style` attributes.
  Object.assign(probe.style, {
    position: 'fixed',
    top: '0',
    left: '0',
    width: '0',
    height: '0',
    visibility: 'hidden',
    pointerEvents: 'none'
  });
  container.append(probe);
  return {
    offset: () => {
      const { top, left } = probe.getBoundingClientRect();
      return { top, left };
    },
    destroy: () => probe.remove()
  };
}
