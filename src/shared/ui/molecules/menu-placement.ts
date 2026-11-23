/** Viewport coordinates (`position: fixed`) of a menu panel's top-left corner. */
export interface MenuPosition {
  top: number;
  left: number;
}

/** The edges of an element in viewport coordinates (a `DOMRect` fits). */
export interface MenuRect {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface MenuSize {
  width: number;
  height: number;
}

/** Minimum distance between a panel and the edges of the viewport. */
export const VIEWPORT_GUTTER = 8;
/** Space between the anchor and the main panel (below or above it). */
const MENU_OFFSET = 4;
/** Space between the main panel and a submenu beside it. */
const SUBMENU_GAP = 4;
/**
 * Panel padding plus border: moving a submenu up by this much lines its
 * first item up with the row that opened it.
 */
const SUBMENU_ALIGN_OFFSET = 5;

/**
 * Main panel: under the anchor, left edges aligned, shifted to stay inside
 * the viewport; above the anchor when it does not fit below.
 */
export function placeMenu(
  anchor: MenuRect,
  menu: MenuSize,
  viewport: MenuSize
): MenuPosition {
  const maxLeft = viewport.width - menu.width - VIEWPORT_GUTTER;
  const left = Math.max(VIEWPORT_GUTTER, Math.min(anchor.left, maxLeft));
  const below = anchor.bottom + MENU_OFFSET;
  const top =
    below + menu.height > viewport.height - VIEWPORT_GUTTER
      ? Math.max(VIEWPORT_GUTTER, anchor.top - menu.height - MENU_OFFSET)
      : below;
  return { top, left };
}

/**
 * Submenu: right of its parent panel with its first item level with `row`.
 * It flips to the left of the panel when it would overflow the viewport on
 * the right (and stays inside the viewport when neither side fits), and moves
 * up or down only as much as needed to stay inside the viewport.
 */
export function placeSubmenu(
  row: Pick<MenuRect, 'top'>,
  parentPanel: Pick<MenuRect, 'left' | 'right'>,
  submenu: MenuSize,
  viewport: MenuSize
): MenuPosition {
  const maxLeft = viewport.width - VIEWPORT_GUTTER - submenu.width;
  const rightSide = parentPanel.right + SUBMENU_GAP;
  const leftSide = parentPanel.left - SUBMENU_GAP - submenu.width;
  const left =
    rightSide <= maxLeft
      ? rightSide
      : leftSide >= VIEWPORT_GUTTER
        ? leftSide
        : Math.max(VIEWPORT_GUTTER, maxLeft);
  const maxTop = viewport.height - VIEWPORT_GUTTER - submenu.height;
  const top = Math.max(
    VIEWPORT_GUTTER,
    Math.min(row.top - SUBMENU_ALIGN_OFFSET, maxTop)
  );
  return { top, left };
}
