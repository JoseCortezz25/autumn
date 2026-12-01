import { useRef } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';

export interface DatabaseColumnResizeHandleProps {
  /** Accessible name, e.g. "Resize Status". */
  label: string;
  /** Current width of the column in CSS pixels. */
  width: number;
  minWidth: number;
  maxWidth: number;
  /** Every pointer move while dragging (live preview, not persisted). */
  onResize: (width: number) => void;
  /** The drag ended (pointer up) or a resize key was pressed: persist it. */
  onResizeEnd: (width: number) => void;
  /** The drag was cancelled (pointer cancel): drop the live preview. */
  onResizeCancel: () => void;
  /** Double-click (or Enter): back to the default width. */
  onReset: () => void;
  className?: string;
}

interface DragState {
  pointerId: number;
  startX: number;
  startWidth: number;
  width: number;
}

const KEYBOARD_STEP = 10;
const KEYBOARD_LARGE_STEP = 50;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

/**
 * Thin vertical grip on a column's right edge. Pointer drag (captured) resizes
 * live and reports the final width once, on pointer up; arrow keys resize by
 * steps (Shift for larger ones); double-click or Enter resets.
 */
export function DatabaseColumnResizeHandle({
  label,
  width,
  minWidth,
  maxWidth,
  onResize,
  onResizeEnd,
  onResizeCancel,
  onReset,
  className
}: DatabaseColumnResizeHandleProps) {
  const dragRef = useRef<DragState | null>(null);

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) {
      return;
    }
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: width,
      width
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
    event.stopPropagation();
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    const next = clamp(
      drag.startWidth + event.clientX - drag.startX,
      minWidth,
      maxWidth
    );
    if (next !== drag.width) {
      drag.width = next;
      onResize(next);
    }
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>, isCommit: boolean) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (isCommit && drag.width !== drag.startWidth) {
      onResizeEnd(drag.width);
    } else {
      onResizeCancel();
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? KEYBOARD_LARGE_STEP : KEYBOARD_STEP;
    if (event.key === 'Enter') {
      event.preventDefault();
      onReset();
      return;
    }
    let next: number | null = null;
    if (event.key === 'ArrowLeft') {
      next = width - step;
    } else if (event.key === 'ArrowRight') {
      next = width + step;
    }
    if (next === null) {
      return;
    }
    event.preventDefault();
    const clamped = clamp(next, minWidth, maxWidth);
    if (clamped !== width) {
      onResizeEnd(clamped);
    }
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      aria-valuenow={width}
      tabIndex={0}
      className={
        className
          ? `database-column-resize-handle ${className}`
          : 'database-column-resize-handle'
      }
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={event => finishDrag(event, true)}
      onPointerCancel={event => finishDrag(event, false)}
      onDoubleClick={event => {
        event.stopPropagation();
        onReset();
      }}
      onKeyDown={handleKeyDown}
    />
  );
}
