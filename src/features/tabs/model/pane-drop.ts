import { PANE_SIDES } from './tab-layout';
import type { PaneSide } from './tab-layout';

/** Where a dragged note would land in the main area. */
export type PaneDropZone =
  /** Home (no pane): the note opens in a tab. */
  | { kind: 'open' }
  /** One pane: that half of it becomes the dragged note's side of a split. */
  | { kind: 'side'; side: PaneSide }
  /** Split view: the pane at `index` (left to right) takes the note. */
  | { kind: 'pane'; index: number };

export interface HorizontalSpan {
  left: number;
  width: number;
}

/**
 * The drop zone under the pointer's `x`. `panes` are the rendered panes, left
 * to right (empty: Home); in a split the gap between them (the divider)
 * belongs to the nearest pane.
 */
export function paneDropZoneAt(
  x: number,
  container: HorizontalSpan,
  panes: ReadonlyArray<HorizontalSpan>,
  isSplit: boolean
): PaneDropZone {
  if (panes.length === 0) {
    return { kind: 'open' };
  }
  if (!isSplit || panes.length < 2) {
    return {
      kind: 'side',
      side:
        x < container.left + container.width / 2
          ? PANE_SIDES.start
          : PANE_SIDES.end
    };
  }
  let nearest = 0;
  let nearestDistance = Number.POSITIVE_INFINITY;
  panes.forEach((pane, index) => {
    const right = pane.left + pane.width;
    const distance = x < pane.left ? pane.left - x : x > right ? x - right : 0;
    if (distance < nearestDistance) {
      nearest = index;
      nearestDistance = distance;
    }
  });
  return { kind: 'pane', index: nearest };
}

export function isSameDropZone(
  a: PaneDropZone | null,
  b: PaneDropZone | null
): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  if (a.kind === 'side' && b.kind === 'side') {
    return a.side === b.side;
  }
  if (a.kind === 'pane' && b.kind === 'pane') {
    return a.index === b.index;
  }
  return a.kind === b.kind;
}
