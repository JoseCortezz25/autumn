import { useRef } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { splitRatioBounds } from '../../model/tab-layout';
import './split-divider.css';

export interface SplitDividerProps {
  label: string;
  orientation?: 'horizontal' | 'vertical';
  /** Share of the container width the first pane takes (0–1). */
  ratio: number;
  /** Narrowest a pane may get, in CSS pixels. */
  minPaneWidth: number;
  /** `id`s of the panes it resizes (`aria-controls`). */
  controls: string;
  onRatioChange: (ratio: number) => void;
  /** Double-click: back to 50/50. */
  onReset: () => void;
}

const KEYBOARD_STEP = 0.02;
const KEYBOARD_LARGE_STEP = 0.1;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Draggable vertical separator between two panes. Pointer drag, arrow keys
 * (Shift for larger steps), Home/End, and double-click to reset. It measures
 * its parent (the pane row) to turn pixels into a ratio.
 */
export function SplitDivider({
  label,
  orientation = 'vertical',
  ratio,
  minPaneWidth,
  controls,
  onRatioChange,
  onReset
}: SplitDividerProps) {
  const dragRef = useRef<{ left: number; width: number } | null>(null);

  function bounds(element: HTMLElement) {
    const rect = element.parentElement?.getBoundingClientRect();
    const width =
      (orientation === 'horizontal' ? rect?.height : rect?.width) ?? 0;
    return splitRatioBounds(width, minPaneWidth);
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) {
      return;
    }
    const container = event.currentTarget.parentElement;
    if (!container) {
      return;
    }
    const rect = container.getBoundingClientRect();
    dragRef.current =
      orientation === 'horizontal'
        ? { left: rect.top, width: rect.height }
        : { left: rect.left, width: rect.width };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.width <= 0) {
      return;
    }
    const { min, max } = splitRatioBounds(drag.width, minPaneWidth);
    onRatioChange(
      clamp(
        ((orientation === 'horizontal' ? event.clientY : event.clientX) -
          drag.left) /
          drag.width,
        min,
        max
      )
    );
  }

  function handlePointerEnd(event: PointerEvent<HTMLDivElement>) {
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const { min, max } = bounds(event.currentTarget);
    const step = event.shiftKey ? KEYBOARD_LARGE_STEP : KEYBOARD_STEP;
    let next: number | null = null;
    if (
      event.key === (orientation === 'horizontal' ? 'ArrowUp' : 'ArrowLeft')
    ) {
      next = ratio - step;
    } else if (
      event.key === (orientation === 'horizontal' ? 'ArrowDown' : 'ArrowRight')
    ) {
      next = ratio + step;
    } else if (event.key === 'Home') {
      next = min;
    } else if (event.key === 'End') {
      next = max;
    } else if (event.key === 'Enter') {
      event.preventDefault();
      onReset();
      return;
    }
    if (next === null) {
      return;
    }
    event.preventDefault();
    onRatioChange(clamp(next, min, max));
  }

  return (
    <div
      role="separator"
      aria-orientation={orientation}
      aria-label={label}
      aria-controls={controls}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(ratio * 100)}
      tabIndex={0}
      className={
        orientation === 'horizontal'
          ? 'split-divider split-divider--horizontal'
          : 'split-divider'
      }
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onDoubleClick={onReset}
      onKeyDown={handleKeyDown}
    >
      <span className="split-divider__line" aria-hidden="true" />
    </div>
  );
}
