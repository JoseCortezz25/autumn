import type { EditorView } from '@tiptap/pm/view';
import { tooltipSpaceOf } from '../../editor/tooltip-space';

/**
 * The floating option list of the block editor's autocompletes (`[[` note
 * titles; the `/` block menu reuses it), drawn like the Live editor's
 * CodeMirror completion tooltip (same classes, so the same stylesheet):
 * below the anchor, flipped above near the bottom edge, kept inside the
 * pane, keyboard-driven by the editor (the list never takes focus).
 */

export interface SuggestionMenuItem {
  label: string;
  /** Right-aligned hint (a shortcut). */
  detail?: string;
}

/** Gap (px) between the text line and the list. */
const ANCHOR_GAP_PX = 3;

let menuCount = 0;

export class SuggestionMenu {
  readonly dom: HTMLElement;
  private readonly list: HTMLUListElement;
  private readonly idPrefix: string;
  private items: ReadonlyArray<SuggestionMenuItem> = [];

  constructor(
    private readonly view: EditorView,
    /** An option was clicked. */
    private readonly onPick: (index: number) => void
  ) {
    menuCount += 1;
    this.idPrefix = `block-editor-suggestion-${menuCount}`;
    this.dom = document.createElement('div');
    this.dom.className = 'cm-tooltip cm-tooltip-autocomplete';
    this.dom.hidden = true;
    this.list = document.createElement('ul');
    this.list.id = this.idPrefix;
    this.list.setAttribute('role', 'listbox');
    this.dom.append(this.list);
    // The editor keeps focus: picking with the mouse never blurs it.
    this.dom.addEventListener('mousedown', event => event.preventDefault());
    this.list.addEventListener('click', event => {
      const item =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>('li[data-index]')
          : null;
      if (item) {
        event.preventDefault();
        this.onPick(Number(item.dataset.index));
      }
    });
    (view.dom.parentElement ?? view.dom).append(this.dom);
  }

  /** The id of the list, for `aria-controls`. */
  get listId(): string {
    return this.idPrefix;
  }

  /** The id of option `index`, for `aria-activedescendant`. */
  optionId(index: number): string {
    return `${this.idPrefix}-${index}`;
  }

  get isVisible(): boolean {
    return this.dom.hidden === false;
  }

  /** Shows `items` under the text at `anchor`, with `selected` highlighted. */
  show(
    items: ReadonlyArray<SuggestionMenuItem>,
    selected: number,
    anchor: number
  ): void {
    if (items !== this.items) {
      this.items = items;
      this.list.replaceChildren(
        ...items.map((item, index) => {
          const option = document.createElement('li');
          option.id = this.optionId(index);
          option.dataset.index = String(index);
          option.setAttribute('role', 'option');
          const label = document.createElement('span');
          label.className = 'cm-completionLabel';
          label.textContent = item.label;
          option.append(label);
          if (item.detail) {
            const detail = document.createElement('span');
            detail.className = 'cm-completionDetail';
            detail.textContent = item.detail;
            option.append(detail);
          }
          return option;
        })
      );
    }
    this.list.querySelectorAll('li').forEach((option, index) => {
      if (index === selected) {
        option.setAttribute('aria-selected', 'true');
      } else {
        option.removeAttribute('aria-selected');
      }
    });
    const wasHidden = this.dom.hidden !== false;
    this.dom.hidden = false;
    this.place(anchor, wasHidden);
    this.list
      .querySelector<HTMLElement>('li[aria-selected]')
      ?.scrollIntoView?.({ block: 'nearest' });
  }

  hide(): void {
    this.dom.hidden = true;
    this.items = [];
    this.list.replaceChildren();
  }

  destroy(): void {
    this.dom.remove();
  }

  /** Below the anchor (above when there is more room there), inside the pane. */
  private place(anchor: number, isOpening: boolean): void {
    let coords: { left: number; top: number; bottom: number };
    try {
      coords = this.view.coordsAtPos(anchor);
    } catch {
      return;
    }
    const space = tooltipSpaceOf(this.view.dom);
    const { offsetWidth: width, offsetHeight: height } = this.dom;
    const below = coords.bottom + ANCHOR_GAP_PX;
    const isAbove =
      below + height > space.bottom &&
      coords.top - space.top > space.bottom - coords.bottom;
    if (isOpening) {
      this.dom.classList.toggle('cm-tooltip-above', isAbove);
    }
    const top = isAbove ? coords.top - ANCHOR_GAP_PX - height : below;
    const left = Math.max(
      space.left,
      Math.min(coords.left, space.right - width)
    );
    this.dom.style.top = `${Math.round(top)}px`;
    this.dom.style.left = `${Math.round(left)}px`;
  }
}
