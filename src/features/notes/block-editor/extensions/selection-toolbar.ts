import { Extension } from '@tiptap/core';
import {
  AllSelection,
  Plugin,
  PluginKey,
  TextSelection
} from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { tooltipSpaceOf } from '../../editor/tooltip-space';
import type { SpaceRect } from '../../editor/tooltip-space';
import { activeBlockFormats } from '../block-formatting';
import type { BlockEditorRuntime } from './block-editor-runtime';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './block-editor-runtime';
import { createFixedOverlayProbe } from './fixed-overlay-offset';
import type { FixedOverlayProbe } from './fixed-overlay-offset';
import { isSelectionInTable } from './table-node';

/**
 * The floating selection toolbar of the block editor, with the Live
 * editor's rules (`selection-toolbar-extension.ts`): shown 8 px above a
 * non-empty selection while the editor (or the toolbar) has focus, flipped
 * below near the top edge, kept inside the pane; hidden while a mouse
 * selection is being dragged and after Escape until the selection changes.
 * This plugin owns an empty host element; the `SelectionToolbar` molecule
 * fills it through a portal (`runtime.onSelectionToolbarChange`). In a
 * table cell only the inline tools apply (`isInlineOnly`).
 */

interface ToolbarFlags {
  /** Keyboard focus is inside the toolbar (keeps it open while the editor blurs). */
  isFocused: boolean;
  isDismissed: boolean;
  isPointerSelecting: boolean;
}

const INITIAL_FLAGS: ToolbarFlags = {
  isFocused: false,
  isDismissed: false,
  isPointerSelecting: false
};

type ToolbarMeta = Partial<ToolbarFlags>;

export const selectionToolbarKey = new PluginKey<ToolbarFlags>(
  'blockSelectionToolbar'
);

/** Space between the selection and the toolbar (px). */
const TOOLBAR_OFFSET_Y = 8;

export const BLOCK_TOOLBAR_HOST_CLASS = 'block-editor__toolbar-host';

/** Keeps the toolbar in the DOM but off-screen (CodeMirror's "outside"). */
const OUTSIDE = '-10000px';

function applyFlags(
  transaction: Transaction,
  value: ToolbarFlags,
  oldState: EditorState
): ToolbarFlags {
  let next = value;
  if (
    transaction.selectionSet &&
    !transaction.selection.eq(oldState.selection)
  ) {
    next = { ...next, isDismissed: false };
  }
  const meta = transaction.getMeta(selectionToolbarKey) as
    ToolbarMeta | undefined;
  return meta ? { ...next, ...meta } : next;
}

function setFlags(view: EditorView, meta: ToolbarMeta): void {
  view.dispatch(view.state.tr.setMeta(selectionToolbarKey, meta));
}

function hasSelectedText(state: EditorState): boolean {
  const { selection } = state;
  return (
    !selection.empty &&
    (selection instanceof TextSelection || selection instanceof AllSelection)
  );
}

/** Whether the toolbar shows for `state` in `view`. */
export function isToolbarVisible(
  view: EditorView,
  state: EditorState
): boolean {
  const flags = selectionToolbarKey.getState(state) ?? INITIAL_FLAGS;
  return (
    view.editable &&
    hasSelectedText(state) &&
    (view.hasFocus() || flags.isFocused) &&
    !flags.isDismissed &&
    !flags.isPointerSelecting
  );
}

/** Keyboard focus entered (`true`) or left (`false`) the toolbar. */
export function setToolbarFocus(view: EditorView, isFocused: boolean): void {
  setFlags(view, { isFocused });
}

/** `⌥F10`: moves keyboard focus into the visible toolbar (its first button). */
export function focusSelectionToolbar(view: EditorView): boolean {
  const button = view.dom.parentElement?.querySelector<HTMLElement>(
    `.${BLOCK_TOOLBAR_HOST_CLASS} button[tabindex="0"]`
  );
  if (!button || !isToolbarVisible(view, view.state)) {
    return false;
  }
  setToolbarFocus(view, true);
  button.focus();
  return true;
}

/**
 * Where the toolbar goes, as CodeMirror places an `above` tooltip: 8 px
 * above the anchor, flipped below when it would leave the space and there
 * is more room below; left-aligned with the anchor, clamped to the space.
 * `null` when the anchor is out of sight.
 */
export function toolbarPlacement(
  anchor: { top: number; bottom: number; left: number },
  size: { width: number; height: number },
  space: SpaceRect,
  isAbove: boolean
): { top: number; left: number; isAbove: boolean } | null {
  if (anchor.bottom <= space.top || anchor.top >= space.bottom) {
    return null;
  }
  let above = isAbove;
  if (
    (above
      ? anchor.top - size.height - TOOLBAR_OFFSET_Y < space.top
      : anchor.bottom + size.height + TOOLBAR_OFFSET_Y > space.bottom) &&
    above === space.bottom - anchor.bottom > anchor.top - space.top
  ) {
    above = !above;
  }
  const left =
    size.width > space.right - space.left
      ? space.left
      : Math.max(space.left, Math.min(anchor.left, space.right - size.width));
  const top = above
    ? anchor.top - size.height - TOOLBAR_OFFSET_Y
    : anchor.bottom + TOOLBAR_OFFSET_Y;
  return { top, left, isAbove: above };
}

class ToolbarView {
  private readonly host: HTMLElement;
  private readonly probe: FixedOverlayProbe;
  private isShown = false;
  private isAbove = true;
  private frame: number | null = null;
  private readonly handleScroll = () => this.place();
  private readonly handleMouseUp = () => {
    this.view.dom.ownerDocument.removeEventListener(
      'mouseup',
      this.handleMouseUp
    );
    if (selectionToolbarKey.getState(this.view.state)?.isPointerSelecting) {
      setFlags(this.view, { isPointerSelecting: false });
    }
  };

  constructor(
    private readonly view: EditorView,
    private readonly runtime: BlockEditorRuntime
  ) {
    this.host = document.createElement('div');
    this.host.className = BLOCK_TOOLBAR_HOST_CLASS;
    this.host.hidden = true;
    // Clicking the toolbar must never collapse the editor selection.
    this.host.addEventListener('mousedown', event => event.preventDefault());
    const parent = view.dom.parentElement ?? view.dom;
    parent.append(this.host);
    this.probe = createFixedOverlayProbe(parent);
    view.dom.ownerDocument.addEventListener('scroll', this.handleScroll, true);
    view.dom.ownerDocument.defaultView?.addEventListener(
      'resize',
      this.handleScroll
    );
    this.update(view, null);
  }

  /** A left-button press in the text starts a mouse selection. */
  startPointerSelection(): void {
    setFlags(this.view, { isPointerSelecting: true });
    this.view.dom.ownerDocument.addEventListener('mouseup', this.handleMouseUp);
  }

  update(view: EditorView, previous: EditorState | null): void {
    const { state } = view;
    const isVisible = isToolbarVisible(view, state);
    if (!isVisible) {
      if (this.isShown) {
        this.isShown = false;
        this.host.hidden = true;
        this.runtime.onSelectionToolbarChange({
          host: this.host,
          formats: null,
          isInlineOnly: false
        });
      }
      return;
    }
    const isOpening = !this.isShown;
    if (
      isOpening ||
      !previous ||
      !previous.doc.eq(state.doc) ||
      !previous.selection.eq(state.selection) ||
      previous.storedMarks !== state.storedMarks
    ) {
      this.runtime.onSelectionToolbarChange({
        host: this.host,
        formats: activeBlockFormats(state),
        isInlineOnly: isSelectionInTable(state)
      });
    }
    if (isOpening) {
      this.isShown = true;
      this.isAbove = true;
      this.host.hidden = false;
    }
    this.place();
    // React fills the host after this update: place again once it has a size.
    if (this.frame === null) {
      this.frame = requestAnimationFrame(() => {
        this.frame = null;
        this.place();
      });
    }
  }

  private place(): void {
    if (!this.isShown) {
      return;
    }
    let anchor: { top: number; bottom: number; left: number };
    try {
      anchor = this.view.coordsAtPos(this.view.state.selection.from, 1);
    } catch {
      return;
    }
    const placement = toolbarPlacement(
      anchor,
      { width: this.host.offsetWidth, height: this.host.offsetHeight },
      tooltipSpaceOf(this.view.dom),
      this.isAbove
    );
    if (!placement) {
      this.host.style.top = OUTSIDE;
      return;
    }
    this.isAbove = placement.isAbove;
    const offset = this.probe.offset();
    this.host.style.top = `${Math.round(placement.top - offset.top)}px`;
    this.host.style.left = `${Math.round(placement.left - offset.left)}px`;
  }

  destroy(): void {
    if (this.frame !== null) {
      cancelAnimationFrame(this.frame);
    }
    this.view.dom.ownerDocument.removeEventListener(
      'scroll',
      this.handleScroll,
      true
    );
    this.view.dom.ownerDocument.defaultView?.removeEventListener(
      'resize',
      this.handleScroll
    );
    this.view.dom.ownerDocument.removeEventListener(
      'mouseup',
      this.handleMouseUp
    );
    if (this.isShown) {
      this.runtime.onSelectionToolbarChange({
        host: this.host,
        formats: null,
        isInlineOnly: false
      });
    }
    this.probe.destroy();
    this.host.remove();
  }
}

/** The block editor's selection toolbar; React renders its buttons. */
export const SelectionToolbarExtension = Extension.create<{
  runtime: BlockEditorRuntime;
}>({
  name: 'blockSelectionToolbar',

  addOptions() {
    return { runtime: HEADLESS_BLOCK_EDITOR_RUNTIME };
  },

  addProseMirrorPlugins() {
    const { runtime } = this.options;
    let toolbarView: ToolbarView | null = null;
    return [
      new Plugin<ToolbarFlags>({
        key: selectionToolbarKey,
        state: {
          init: () => INITIAL_FLAGS,
          apply: (transaction, value, oldState) =>
            applyFlags(transaction, value, oldState)
        },
        props: {
          handleKeyDown: (view, event) => {
            if (
              event.key !== 'Escape' ||
              event.metaKey ||
              event.ctrlKey ||
              event.altKey ||
              !isToolbarVisible(view, view.state)
            ) {
              return false;
            }
            setFlags(view, { isDismissed: true });
            return true;
          },
          handleDOMEvents: {
            mousedown: (_view, event) => {
              if (event.button === 0 && !event.defaultPrevented) {
                toolbarView?.startPointerSelection();
              }
              return false;
            }
          }
        },
        view: view => {
          toolbarView = new ToolbarView(view, runtime);
          const current = toolbarView;
          return {
            update: (updated, previous) => current.update(updated, previous),
            destroy: () => {
              current.destroy();
              if (toolbarView === current) {
                toolbarView = null;
              }
            }
          };
        }
      })
    ];
  }
});
