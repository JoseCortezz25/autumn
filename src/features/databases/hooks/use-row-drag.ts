import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { NOTE_PLACEMENTS } from '@/features/notes/api/note.contracts';
import type { RowAnchorRequest } from '../api/database.contracts';

/** Pixels the pointer travels before a press on the handle becomes a drag. */
const DRAG_THRESHOLD_PX = 4;

/** Attribute that marks a table row with its row (note) id. */
export const ROW_ID_ATTRIBUTE = 'data-row-id';

export interface RowDragOptions {
  /** Manual reorder is allowed (the view has no sort). */
  isEnabled: boolean;
  /** One drop: the dragged row and where it lands. Called once per drag. */
  onDrop: (rowId: string, target: RowAnchorRequest) => void;
  /** A drag started while reordering is disabled. */
  onBlocked: () => void;
}

export interface RowDrag {
  /** The row being dragged, while a drag is under way. */
  draggingRowId: string | null;
  /** Where the dragged row would land: drawn as a line on that row. */
  dropTarget: RowAnchorRequest | null;
  /** Starts tracking a press on a row's handle. */
  startDrag: (event: ReactPointerEvent<HTMLElement>, rowId: string) => void;
  /**
   * Whether the click that follows a press should be ignored (the press was
   * a drag). Reading it resets it.
   */
  consumeClick: () => boolean;
}

/** Row and side under the pointer, from the row element it is over. */
function targetAt(event: PointerEvent): RowAnchorRequest | null {
  if (!(event.target instanceof Element)) {
    return null;
  }
  const row = event.target.closest<HTMLElement>(`[${ROW_ID_ATTRIBUTE}]`);
  const noteId = row?.getAttribute(ROW_ID_ATTRIBUTE);
  if (!row || !noteId) {
    return null;
  }
  const rect = row.getBoundingClientRect();
  return {
    noteId,
    placement:
      event.clientY < rect.top + rect.height / 2
        ? NOTE_PLACEMENTS.before
        : NOTE_PLACEMENTS.after
  };
}

/**
 * Pointer drag of table rows by their handle: a press that moves past a
 * small threshold drags the row, shows where it would land, and reports one
 * drop on release. Escape or a cancelled pointer drops nothing.
 */
export function useRowDrag({
  isEnabled,
  onDrop,
  onBlocked
}: RowDragOptions): RowDrag {
  const [draggingRowId, setDraggingRowId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<RowAnchorRequest | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const shouldSkipClickRef = useRef(false);

  useEffect(() => () => stopRef.current?.(), []);

  function startDrag(event: ReactPointerEvent<HTMLElement>, rowId: string) {
    if (event.button !== 0) {
      return;
    }
    stopRef.current?.();
    const startX = event.clientX;
    const startY = event.clientY;
    let isDragging = false;
    let target: RowAnchorRequest | null = null;

    function stop() {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleCancel);
      window.removeEventListener('keydown', handleKey, true);
      stopRef.current = null;
      setDraggingRowId(null);
      setDropTarget(null);
    }

    function handleMove(moveEvent: PointerEvent) {
      if (!isDragging) {
        const distance = Math.hypot(
          moveEvent.clientX - startX,
          moveEvent.clientY - startY
        );
        if (distance < DRAG_THRESHOLD_PX) {
          return;
        }
        isDragging = true;
        shouldSkipClickRef.current = true;
        if (!isEnabled) {
          stop();
          onBlocked();
          return;
        }
        setDraggingRowId(rowId);
      }
      moveEvent.preventDefault();
      target = targetAt(moveEvent);
      setDropTarget(target);
    }

    function handleUp() {
      const dropped = isDragging ? target : null;
      stop();
      if (dropped) {
        onDrop(rowId, dropped);
      }
    }

    function handleCancel() {
      stop();
    }

    function handleKey(keyEvent: KeyboardEvent) {
      if (keyEvent.key === 'Escape' && isDragging) {
        keyEvent.preventDefault();
        keyEvent.stopPropagation();
        stop();
      }
    }

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleCancel);
    window.addEventListener('keydown', handleKey, true);
    stopRef.current = stop;
  }

  function consumeClick(): boolean {
    const shouldSkip = shouldSkipClickRef.current;
    shouldSkipClickRef.current = false;
    return shouldSkip;
  }

  return { draggingRowId, dropTarget, startDrag, consumeClick };
}
