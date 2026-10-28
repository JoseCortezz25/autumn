import { Prec, StateEffect, StateField } from '@codemirror/state';
import type { EditorState, Extension } from '@codemirror/state';
import { ViewPlugin, keymap, showTooltip } from '@codemirror/view';
import type { Tooltip, TooltipView, EditorView } from '@codemirror/view';
import { activeFormats } from './formatting-transforms';
import type { FormatState } from './formatting-transforms';
import { isEditorFocused } from './live-preview-extension';

/**
 * Floating selection toolbar: a CodeMirror tooltip (positioned above the
 * selection, flipped below near the top edge, re-measured on scroll) whose
 * empty host element the React molecule fills through a portal. This module
 * only decides *when* it shows and *what* is active; the buttons, copy and
 * keyboard roving live in `SelectionToolbar`.
 */

/** Host element plus the formats at the selection; `null` when removed. */
export interface SelectionToolbarChange {
  host: HTMLElement;
  formats: FormatState | null;
}

export interface SelectionToolbarRuntime {
  onSelectionToolbarChange: (change: SelectionToolbarChange) => void;
}

/** Keyboard focus is inside the toolbar (keeps it open while the editor blurs). */
export const setToolbarFocus = StateEffect.define<boolean>();
const dismissToolbar = StateEffect.define<null>();
const setPointerSelecting = StateEffect.define<boolean>();

interface ToolbarFlags {
  isFocused: boolean;
  isDismissed: boolean;
  isPointerSelecting: boolean;
}

const INITIAL_FLAGS: ToolbarFlags = {
  isFocused: false,
  isDismissed: false,
  isPointerSelecting: false
};

const flagsField = StateField.define<ToolbarFlags>({
  create: () => INITIAL_FLAGS,
  update: (value, transaction) => {
    let next = value;
    if (
      transaction.selection &&
      !transaction.selection.main.eq(transaction.startState.selection.main)
    ) {
      next = { ...next, isDismissed: false };
    }
    for (const effect of transaction.effects) {
      if (effect.is(setToolbarFocus)) {
        next = { ...next, isFocused: effect.value };
      } else if (effect.is(dismissToolbar)) {
        next = { ...next, isDismissed: true };
      } else if (effect.is(setPointerSelecting)) {
        next = { ...next, isPointerSelecting: effect.value };
      }
    }
    return next;
  }
});

/** Space between the selection and the toolbar (px). */
const TOOLBAR_OFFSET = { x: 0, y: 8 };

export const TOOLBAR_HOST_CLASS = 'cm-selection-toolbar-host';

/**
 * The toolbar for `runtime`. One `create` function per extension, so
 * CodeMirror keeps the same tooltip DOM while the selection moves.
 */
export function selectionToolbar(runtime: SelectionToolbarRuntime): Extension {
  function create(view: EditorView): TooltipView {
    const host = document.createElement('div');
    host.className = TOOLBAR_HOST_CLASS;
    // Clicking the toolbar must never collapse the editor selection.
    host.addEventListener('mousedown', event => event.preventDefault());
    const notify = (state: EditorState) =>
      runtime.onSelectionToolbarChange({ host, formats: activeFormats(state) });
    return {
      dom: host,
      offset: TOOLBAR_OFFSET,
      resize: false,
      mount: () => notify(view.state),
      update: update => {
        if (update.docChanged || update.selectionSet) {
          notify(update.state);
        }
      },
      destroy: () => runtime.onSelectionToolbarChange({ host, formats: null })
    };
  }

  function tooltipFor(state: EditorState): Tooltip | null {
    const { main } = state.selection;
    const flags = state.field(flagsField);
    const isVisible =
      !main.empty &&
      (isEditorFocused(state) || flags.isFocused) &&
      !flags.isDismissed &&
      !flags.isPointerSelecting;
    return isVisible ? { pos: main.from, above: true, create } : null;
  }

  const toolbarField = StateField.define<Tooltip | null>({
    create: tooltipFor,
    update: (value, transaction) => {
      const next = tooltipFor(transaction.state);
      return value && next && value.pos === next.pos ? value : next;
    },
    provide: field => showTooltip.from(field)
  });

  /** Hides the toolbar while a mouse selection is still being dragged. */
  const pointerTracker = ViewPlugin.fromClass(
    class {
      private readonly handleMouseUp = () => {
        this.view.dom.ownerDocument.removeEventListener(
          'mouseup',
          this.handleMouseUp
        );
        this.view.dispatch({ effects: setPointerSelecting.of(false) });
      };

      constructor(private readonly view: EditorView) {}

      startSelecting() {
        this.view.dispatch({ effects: setPointerSelecting.of(true) });
        this.view.dom.ownerDocument.addEventListener(
          'mouseup',
          this.handleMouseUp
        );
      }

      destroy() {
        this.view.dom.ownerDocument.removeEventListener(
          'mouseup',
          this.handleMouseUp
        );
      }
    },
    {
      eventHandlers: {
        mousedown(event) {
          if (event.button === 0 && !event.defaultPrevented) {
            this.startSelecting();
          }
          return false;
        }
      }
    }
  );

  const toolbarKeymap = Prec.high(
    keymap.of([
      {
        key: 'Escape',
        run: view => {
          if (!view.state.field(toolbarField)) {
            return false;
          }
          view.dispatch({ effects: dismissToolbar.of(null) });
          return true;
        }
      }
    ])
  );

  return [flagsField, toolbarField, pointerTracker, toolbarKeymap];
}

/** Alt+F10: moves keyboard focus into the visible toolbar. */
export function focusSelectionToolbar(view: EditorView): boolean {
  const button = view.dom.querySelector<HTMLElement>(
    `.${TOOLBAR_HOST_CLASS} button[tabindex="0"]`
  );
  if (!button) {
    return false;
  }
  view.dispatch({ effects: setToolbarFocus.of(true) });
  button.focus();
  return true;
}
