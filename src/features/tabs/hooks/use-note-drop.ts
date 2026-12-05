import { useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { carriesNoteDrag, readNoteDragData } from '@/shared/dnd/note-drag';
import { isSameDropZone, paneDropZoneAt } from '../model/pane-drop';
import type { HorizontalSpan, PaneDropZone } from '../model/pane-drop';

/** Marks the direct children of the drop area that are panes. */
export const DROP_PANE_ATTRIBUTE = 'data-drop-pane';

export interface NoteDropOptions {
  /** Split view is on screen (drops target a pane instead of a half). */
  isSplit: boolean;
  isStacked?: boolean;
  isEnabled: boolean;
  onDropNote: (noteId: string, zone: PaneDropZone) => void;
}

export interface NoteDropControl {
  /** The zone a dragged note is over right now (`null`: no note drag). */
  zone: PaneDropZone | null;
  /** Capture-phase handlers for the panes row. */
  handlers: {
    onDragEnterCapture: (event: DragEvent<HTMLElement>) => void;
    onDragOverCapture: (event: DragEvent<HTMLElement>) => void;
    onDragLeaveCapture: (event: DragEvent<HTMLElement>) => void;
    onDropCapture: (event: DragEvent<HTMLElement>) => void;
  };
}

function spanOf(element: Element, stacked: boolean): HorizontalSpan {
  const rect = element.getBoundingClientRect();
  return stacked
    ? { left: rect.top, width: rect.height }
    : { left: rect.left, width: rect.width };
}

function isNoteDrag(event: DragEvent<HTMLElement>): boolean {
  return carriesNoteDrag(Array.from(event.dataTransfer.types));
}

/**
 * Drop target for notes dragged from the sidebar or the tab strip onto the
 * main area. It only reacts to the note drag type: file drags (image upload
 * in the editor) and text pass through untouched. Note drags are handled in
 * the capture phase and stopped there, so the editor never inserts them.
 */
export function useNoteDrop({
  isSplit,
  isStacked = false,
  isEnabled,
  onDropNote
}: NoteDropOptions): NoteDropControl {
  const [zone, setZone] = useState<PaneDropZone | null>(null);
  const depthRef = useRef(0);

  // A drag that ends anywhere (Escape, dropped elsewhere) clears the overlay.
  useEffect(() => {
    if (zone === null) {
      return;
    }
    function clear() {
      depthRef.current = 0;
      setZone(null);
    }
    window.addEventListener('dragend', clear);
    window.addEventListener('drop', clear);
    return () => {
      window.removeEventListener('dragend', clear);
      window.removeEventListener('drop', clear);
    };
  }, [zone]);

  function zoneAt(event: DragEvent<HTMLElement>): PaneDropZone {
    const container = event.currentTarget;
    const panes = Array.from(container.children).filter(child =>
      child.hasAttribute(DROP_PANE_ATTRIBUTE)
    );
    return paneDropZoneAt(
      isSplit && isStacked ? event.clientY : event.clientX,
      spanOf(container, isSplit && isStacked),
      panes.map(pane => spanOf(pane, isSplit && isStacked)),
      isSplit
    );
  }

  function accept(event: DragEvent<HTMLElement>): boolean {
    if (!isEnabled || !isNoteDrag(event)) {
      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  function updateZone(event: DragEvent<HTMLElement>) {
    const next = zoneAt(event);
    setZone(current => (isSameDropZone(current, next) ? current : next));
  }

  return {
    zone,
    handlers: {
      onDragEnterCapture: event => {
        if (!accept(event)) {
          return;
        }
        depthRef.current += 1;
        updateZone(event);
      },
      onDragOverCapture: event => {
        if (!accept(event)) {
          return;
        }
        event.dataTransfer.dropEffect = 'move';
        updateZone(event);
      },
      onDragLeaveCapture: event => {
        if (!isNoteDrag(event)) {
          return;
        }
        depthRef.current = Math.max(0, depthRef.current - 1);
        if (depthRef.current === 0) {
          setZone(null);
        }
      },
      onDropCapture: event => {
        if (!accept(event)) {
          return;
        }
        const target = zoneAt(event);
        depthRef.current = 0;
        setZone(null);
        const noteId = readNoteDragData(event.dataTransfer);
        if (noteId) {
          onDropNote(noteId, target);
        }
      }
    }
  };
}
