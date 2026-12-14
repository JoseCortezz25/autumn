import { useRef } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import './sidebar-resize-handle.css';

export interface SidebarResizeHandleProps {
  label: string;
  width: number;
  minWidth: number;
  maxWidth: number;
  controls: string;
  onWidthChange: (width: number) => void;
  onReset: () => void;
  onResizingChange: (isResizing: boolean) => void;
}

const KEYBOARD_STEP = 12;
const KEYBOARD_LARGE_STEP = 32;

function clampWidth(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Draggable right-edge separator for the notes sidebar. Supports pointer drag,
 * keyboard arrows (Shift for larger steps), Home/End, and double-click or
 * Enter to reset.
 */
export function SidebarResizeHandle({
  label,
  width,
  minWidth,
  maxWidth,
  controls,
  onWidthChange,
  onReset,
  onResizingChange
}: SidebarResizeHandleProps) {
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) {
      return;
    }
    dragRef.current = { startX: event.clientX, startWidth: width };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    onResizingChange(true);
    event.preventDefault();
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) {
      return;
    }
    const next = clampWidth(
      Math.round(drag.startWidth + (event.clientX - drag.startX)),
      minWidth,
      maxWidth
    );
    onWidthChange(next);
  }

  function handlePointerEnd(event: PointerEvent<HTMLDivElement>) {
    if (dragRef.current === null) {
      return;
    }
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    }
    onResizingChange(false);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? KEYBOARD_LARGE_STEP : KEYBOARD_STEP;
    let next: number | null = null;
    if (event.key === 'ArrowLeft') {
      next = width - step;
    } else if (event.key === 'ArrowRight') {
      next = width + step;
    } else if (event.key === 'Home') {
      next = minWidth;
    } else if (event.key === 'End') {
      next = maxWidth;
    } else if (event.key === 'Enter') {
      event.preventDefault();
      onReset();
      return;
    }
    if (next === null) {
      return;
    }
    event.preventDefault();
    onWidthChange(clampWidth(next, minWidth, maxWidth));
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-controls={controls}
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      aria-valuenow={width}
      tabIndex={0}
      className="sidebar-resize-handle"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onLostPointerCapture={handlePointerEnd}
      onDoubleClick={onReset}
      onKeyDown={handleKeyDown}
    >
      <span className="sidebar-resize-handle__line" aria-hidden="true" />
    </div>
  );
}
