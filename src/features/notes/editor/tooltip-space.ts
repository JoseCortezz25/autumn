import type { EditorView } from '@codemirror/view';

export interface SpaceRect {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

const CLIPPING_OVERFLOW = /(auto|scroll|hidden|clip)/;

/** The part of `rect` that is also inside `bounds`. */
export function intersectRects(rect: SpaceRect, bounds: SpaceRect): SpaceRect {
  return {
    top: Math.max(rect.top, bounds.top),
    left: Math.max(rect.left, bounds.left),
    bottom: Math.min(rect.bottom, bounds.bottom),
    right: Math.min(rect.right, bounds.right)
  };
}

/**
 * Where editor tooltips (selection toolbar, autocomplete) may sit: the window
 * narrowed by every ancestor that clips its overflow. CodeMirror's default is
 * the whole window, so in a split pane a toolbar near the edge was pushed
 * under the neighbouring pane and cut off.
 */
export function editorTooltipSpace(view: EditorView): SpaceRect {
  return tooltipSpaceOf(view.dom);
}

/** `editorTooltipSpace` for any editor element (the block editor's too). */
export function tooltipSpaceOf(editorElement: HTMLElement): SpaceRect {
  let space: SpaceRect = {
    top: 0,
    left: 0,
    bottom: window.innerHeight,
    right: window.innerWidth
  };
  for (
    let element = editorElement.parentElement;
    element !== null && element !== document.body;
    element = element.parentElement
  ) {
    const style = getComputedStyle(element);
    if (
      CLIPPING_OVERFLOW.test(style.overflowX) ||
      CLIPPING_OVERFLOW.test(style.overflowY)
    ) {
      space = intersectRects(space, element.getBoundingClientRect());
    }
  }
  return space;
}
