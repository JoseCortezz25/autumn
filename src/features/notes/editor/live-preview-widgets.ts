import { WidgetType } from '@codemirror/view';
import type { EditorView } from '@codemirror/view';
import type { TableData } from './live-preview-plan';
import { taskToggleChange } from './live-preview-plan';
import type { LinkResolution } from '../model/link-resolution';

/** Copy and URL policy injected by the React molecule (no IPC here). */
export interface LivePreviewRuntime {
  /** Maps an image `src` to a loadable URL, or `null` to block it. */
  resolveImageSource: (src: string) => string | null;
  blockedImageLabel: (alt: string) => string;
  brokenImageLabel: (alt: string) => string;
  taskCheckboxLabel: string;
  /** Opens the note a `[[target]]` link points to (creating it when unresolved). */
  onOpenWikilink: (target: string) => void;
  /** Tooltip of a wiki-link chip. */
  wikilinkTitle: (target: string, resolution: LinkResolution) => string;
}

/**
 * Natural sizes of images seen in this session. New image widgets reserve
 * the right aspect ratio from the first frame, so re-creating a widget (or
 * the line around it) never makes the document jump.
 */
const naturalSizes = new Map<string, { width: number; height: number }>();

function imageChip(className: string, text: string): HTMLElement {
  const chip = document.createElement('span');
  chip.className = `cm-lp-image-chip ${className}`;
  chip.textContent = text;
  return chip;
}

export class ImageWidget extends WidgetType {
  constructor(
    private readonly src: string,
    private readonly alt: string,
    private readonly isBlock: boolean,
    private readonly runtime: LivePreviewRuntime
  ) {
    super();
  }

  /** Same image → keep the existing DOM (no reload, no flicker). */
  eq(other: ImageWidget): boolean {
    return (
      other.src === this.src &&
      other.alt === this.alt &&
      other.isBlock === this.isBlock
    );
  }

  get estimatedHeight(): number {
    const resolved = this.runtime.resolveImageSource(this.src);
    const size = resolved ? naturalSizes.get(resolved) : undefined;
    return size && this.isBlock ? Math.min(size.height, 480) + 12 : -1;
  }

  toDOM(): HTMLElement {
    const wrapper = document.createElement('span');
    wrapper.className = this.isBlock
      ? 'cm-lp-image cm-lp-image--block'
      : 'cm-lp-image';
    const resolved = this.runtime.resolveImageSource(this.src);
    if (!resolved) {
      wrapper.append(
        imageChip(
          'cm-lp-image-chip--blocked',
          this.runtime.blockedImageLabel(this.alt)
        )
      );
      return wrapper;
    }
    const image = document.createElement('img');
    image.alt = this.alt;
    image.decoding = 'async';
    image.draggable = false;
    const known = naturalSizes.get(resolved);
    if (known) {
      image.width = known.width;
      image.height = known.height;
    }
    image.addEventListener('load', () => {
      naturalSizes.set(resolved, {
        width: image.naturalWidth,
        height: image.naturalHeight
      });
    });
    image.addEventListener('error', () => {
      image.replaceWith(
        imageChip(
          'cm-lp-image-chip--broken',
          this.runtime.brokenImageLabel(this.alt)
        )
      );
    });
    image.src = resolved;
    wrapper.append(image);
    return wrapper;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

export class TaskCheckboxWidget extends WidgetType {
  constructor(
    private readonly isChecked: boolean,
    private readonly label: string
  ) {
    super();
  }

  eq(other: TaskCheckboxWidget): boolean {
    return other.isChecked === this.isChecked && other.label === this.label;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement('span');
    wrapper.className = 'cm-lp-task';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = this.isChecked;
    checkbox.tabIndex = -1;
    checkbox.setAttribute('aria-label', this.label);
    // Keep the caret where it is; the click itself toggles the source text.
    checkbox.addEventListener('mousedown', event => event.preventDefault());
    checkbox.addEventListener('click', event => {
      event.preventDefault();
      const line = view.state.doc.lineAt(view.posAtDOM(wrapper));
      const change = taskToggleChange(line.text, line.from);
      if (change) {
        view.dispatch({ changes: change, userEvent: 'input.toggle-task' });
      }
    });
    wrapper.append(checkbox);
    return wrapper;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

export class BulletWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const bullet = document.createElement('span');
    bullet.className = 'cm-lp-bullet';
    bullet.setAttribute('aria-hidden', 'true');
    return bullet;
  }
}

export class RuleWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const rule = document.createElement('span');
    rule.className = 'cm-lp-rule';
    rule.setAttribute('role', 'separator');
    return rule;
  }
}

export class TableWidget extends WidgetType {
  private readonly signature: string;

  constructor(private readonly table: TableData) {
    super();
    this.signature = JSON.stringify(table);
  }

  eq(other: TableWidget): boolean {
    return other.signature === this.signature;
  }

  toDOM(): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.className = 'cm-lp-table';
    const table = document.createElement('table');
    const alignOf = (index: number) => this.table.alignments[index] ?? null;
    const fillRow = (cells: string[], tag: 'th' | 'td') => {
      const row = document.createElement('tr');
      cells.forEach((text, index) => {
        const cell = document.createElement(tag);
        // Text only: cell Markdown/HTML is never interpreted as markup.
        cell.textContent = text;
        const align = alignOf(index);
        if (align) {
          cell.classList.add(`cm-lp-align-${align}`);
        }
        row.append(cell);
      });
      return row;
    };
    const head = document.createElement('thead');
    head.append(fillRow(this.table.header, 'th'));
    const body = document.createElement('tbody');
    for (const cells of this.table.rows) {
      body.append(fillRow(cells, 'td'));
    }
    table.append(head, body);
    wrapper.append(table);
    return wrapper;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

/**
 * Rendered `[[target|alias]]`: a link chip (text only, never markup). A plain
 * click opens the target; resolved, ambiguous and unresolved links differ in
 * style only.
 */
export class WikilinkWidget extends WidgetType {
  constructor(
    private readonly label: string,
    private readonly target: string,
    private readonly resolution: LinkResolution,
    private readonly runtime: LivePreviewRuntime
  ) {
    super();
  }

  eq(other: WikilinkWidget): boolean {
    return (
      other.label === this.label &&
      other.target === this.target &&
      other.resolution.state === this.resolution.state &&
      other.resolution.matchCount === this.resolution.matchCount
    );
  }

  toDOM(): HTMLElement {
    const chip = document.createElement('span');
    chip.className = `cm-wikilink-chip cm-wikilink-chip--${this.resolution.state}`;
    chip.textContent = this.label;
    chip.title = this.runtime.wikilinkTitle(this.target, this.resolution);
    chip.setAttribute('role', 'link');
    chip.dataset.target = this.target;
    // Keep the caret where it is; the click itself navigates.
    chip.addEventListener('mousedown', event => {
      if (event.button === 0) {
        event.preventDefault();
      }
    });
    chip.addEventListener('click', event => {
      event.preventDefault();
      this.runtime.onOpenWikilink(this.target);
    });
    return chip;
  }

  ignoreEvent(event: Event): boolean {
    return event.type === 'mousedown' || event.type === 'click';
  }
}
