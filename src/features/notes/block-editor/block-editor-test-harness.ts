import { Editor, getSchema } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { buildLinkTitleIndex } from '../model/link-resolution';
import type { LinkTitleIndex } from '../model/link-resolution';
import { noteMessages } from '../messages';
import { createBlockEditorExtensions } from './extensions/block-editor-extensions';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './extensions/block-editor-runtime';
import type { BlockEditorRuntime } from './extensions/block-editor-runtime';
import { FIXED_OVERLAY_PROBE_CLASS } from './extensions/fixed-overlay-offset';
import { currentMarkdown } from './extensions/markdown-sync';
import {
  parseMarkdownTable,
  serializeMarkdownTable
} from '../model/markdown-table';
import { splitTableMetadata } from '../model/table-metadata';
import {
  fitTableStyle,
  formatTableStyleComment,
  hasTintsOutside
} from '../model/table-style';
import {
  fitTableWidths,
  formatTableWidthsComment
} from '../model/table-widths';
import { loadBlockDocument } from './markdown/block-document';
import {
  LINE_ENDINGS,
  detectLineEnding,
  withLineEnding
} from './markdown/line-endings';

/**
 * Test support for the block editor's behaviour tests: an editor attached
 * to the (happy-dom) document with the app's copy, and input helpers that
 * go through ProseMirror's own key and text handlers (the path a key press
 * takes). Used by tests only.
 */

const schema = getSchema(createBlockEditorExtensions());
const editors: Editor[] = [];

export const TEST_TITLES = buildLinkTitleIndex([
  { id: 'n1', title: 'Plan', createdAt: 1 },
  { id: 'n2', title: 'Planning', createdAt: 2 }
]);

/** A runtime with the app's copy; callbacks do nothing unless overridden. */
export function testRuntime(
  overrides: Partial<BlockEditorRuntime> = {}
): BlockEditorRuntime {
  const formatting = noteMessages.formatting;
  return {
    ...HEADLESS_BLOCK_EDITOR_RUNTIME,
    codeBlock: noteMessages.codeBlock,
    formattingLabels: {
      tableHeader: formatting.tableHeader,
      calloutPlaceholder: noteMessages.callout.placeholder,
      linkUrlPlaceholder: formatting.linkUrlPlaceholder,
      slashCommands: formatting.slashCommands
    },
    columnLabels: formatting.columns,
    pageLinkLabels: noteMessages.pageLink,
    tableColumnResizeLabel: noteMessages.workspace.tableColumnResize,
    tableAddRowLabel: noteMessages.workspace.tableAddRow,
    tableAddRowTitle: noteMessages.workspace.tableAddRowTitle,
    ...overrides
  };
}

export function openTestEditor(
  markdown: string,
  options: { runtime?: BlockEditorRuntime; linkIndex?: LinkTitleIndex } = {}
): Editor {
  const loaded = loadBlockDocument(markdown, schema);
  const element = document.createElement('div');
  document.body.append(element);
  const editor = new Editor({
    element,
    extensions: createBlockEditorExtensions({
      initialMarkdown: loaded.segmented,
      runtime: options.runtime ?? testRuntime(),
      linkIndex: options.linkIndex ?? TEST_TITLES
    }),
    content: { type: 'doc', content: loaded.content }
  });
  editors.push(editor);
  return editor;
}

/** Destroys every editor opened by the current test. */
export function destroyTestEditors(): void {
  while (editors.length > 0) {
    const editor = editors.pop();
    editor?.view.dom.parentElement?.remove();
    editor?.destroy();
  }
}

export function markdownOf(editor: Editor): string | null {
  return currentMarkdown(editor.state);
}

/**
 * `note` after an edit in the table written as `table` (any line endings):
 * the table regenerated (P-TBL-09), everything else as written. Every
 * cell writes back as written (a cell keeps what it cannot hold as text).
 * The metadata comments above the table stay as written, in their order,
 * when they fit the table (a widths comment with one token per column, a
 * style comment tinting no row or column the table lacks), else they are
 * written anew for the table.
 */
export function withRegeneratedTable(note: string, table: string): string {
  const lineEnding = detectLineEnding(note);
  const metadata = splitTableMetadata(withLineEnding(table, LINE_ENDINGS.lf));
  const parsed = parseMarkdownTable(metadata.table);
  if (!parsed) {
    return note;
  }
  const columns = parsed.header.length;
  const rows = parsed.rows.length + 1;
  const { widths, style } = metadata;
  const widthsLine =
    widths === null || widths.length === columns
      ? metadata.widthsComment
      : formatTableWidthsComment(fitTableWidths(widths, columns));
  const styleLine =
    style === null || !hasTintsOutside(style, rows, columns)
      ? metadata.styleComment
      : formatTableStyleComment(fitTableStyle(style, rows, columns));
  const lines = metadata.isStyleFirst
    ? [styleLine, widthsLine]
    : [widthsLine, styleLine];
  const regenerated = [
    ...lines.filter(line => line !== ''),
    serializeMarkdownTable(parsed)
  ].join('\n');
  return note.replace(
    withLineEnding(table, lineEnding),
    withLineEnding(regenerated, lineEnding)
  );
}

const isMac =
  typeof navigator !== 'undefined' &&
  /Mac|iP(hone|[oa]d)/.test(navigator.platform);

export interface KeyModifiers {
  isMod?: boolean;
  isShift?: boolean;
  isAlt?: boolean;
  isCtrl?: boolean;
}

/** A key press as ProseMirror's keydown handler receives it; `true` when handled. */
export function press(
  editor: Editor,
  key: string,
  modifiers: KeyModifiers = {}
): boolean {
  const event = new KeyboardEvent('keydown', {
    key,
    metaKey: Boolean(modifiers.isMod) && isMac,
    ctrlKey: (Boolean(modifiers.isMod) && !isMac) || Boolean(modifiers.isCtrl),
    shiftKey: Boolean(modifiers.isShift),
    altKey: Boolean(modifiers.isAlt),
    bubbles: true,
    cancelable: true
  });
  const { view } = editor;
  return Boolean(
    view.someProp('handleKeyDown', handler => handler(view, event))
  );
}

/** Typing, one character at a time, through the text input handler. */
export function type(editor: Editor, text: string): void {
  for (const character of text) {
    const { view } = editor;
    const { from, to } = view.state.selection;
    const insert = () => view.state.tr.insertText(character, from, to);
    const isHandled = view.someProp('handleTextInput', handler =>
      handler(view, from, to, character, insert)
    );
    if (!isHandled) {
      view.dispatch(insert());
    }
  }
}

/** Backspace, through the key handlers, else ProseMirror's default. */
export function backspace(editor: Editor): void {
  if (press(editor, 'Backspace')) {
    return;
  }
  const { state } = editor;
  const { from, to, empty } = state.selection;
  editor.view.dispatch(
    empty ? state.tr.delete(from - 1, from) : state.tr.delete(from, to)
  );
}

function textRange(editor: Editor, text: string): { from: number; to: number } {
  let range: { from: number; to: number } | null = null;
  editor.state.doc.descendants((node, position) => {
    if (range === null && node.isText && node.text?.includes(text)) {
      const from = position + (node.text?.indexOf(text) ?? 0);
      range = { from, to: from + text.length };
    }
  });
  if (!range) {
    throw new Error(`No text "${text}"`);
  }
  return range;
}

export function selectText(editor: Editor, text: string): void {
  const { from, to } = textRange(editor, text);
  editor.view.dispatch(
    editor.state.tr.setSelection(
      TextSelection.create(editor.state.doc, from, to)
    )
  );
}

/** Puts the caret `offset` characters into the first occurrence of `text`. */
export function caretIn(editor: Editor, text: string, offset: number): void {
  const { from } = textRange(editor, text);
  editor.view.dispatch(
    editor.state.tr.setSelection(
      TextSelection.create(editor.state.doc, from + offset)
    )
  );
}

export function caretAtEnd(editor: Editor): void {
  editor.view.dispatch(
    editor.state.tr.setSelection(TextSelection.atEnd(editor.state.doc))
  );
}

export function caretAtStart(editor: Editor): void {
  editor.view.dispatch(
    editor.state.tr.setSelection(TextSelection.atStart(editor.state.doc))
  );
}

/** The editor's (or its pane's) element matching `selector`. */
export function elementIn<TElement extends Element>(
  editor: Editor,
  selector: string
): TElement {
  const found = (
    editor.view.dom.parentElement ?? editor.view.dom
  ).querySelector<TElement>(selector);
  if (!found) {
    throw new Error(`No ${selector}`);
  }
  return found;
}

/** Left and right edges of the laid-out blocks (`layOutBlocks`). */
export const LAYOUT_LEFT = 200;
export const LAYOUT_RIGHT = 800;

/** Gives `element` a fixed box (happy-dom has no layout). */
export function setRect(
  element: Element,
  box: { top: number; bottom: number; left?: number; right?: number }
) {
  const left = box.left ?? LAYOUT_LEFT;
  const right = box.right ?? LAYOUT_RIGHT;
  const rect = {
    top: box.top,
    bottom: box.bottom,
    left,
    right,
    width: right - left,
    height: box.bottom - box.top,
    x: left,
    y: box.top,
    toJSON: () => ({})
  };
  Object.defineProperty(element, 'getBoundingClientRect', {
    configurable: true,
    value: () => rect
  });
}

/**
 * Lays the editor out: top-level blocks 40 px tall, 10 px apart from
 * y = 100; a list is 30 px per item, nested items 24 px further right.
 */
export function layOutBlocks(editor: Editor): void {
  const { view } = editor;
  setRect(view.dom, { top: 50, bottom: 1000 });
  let position = 0;
  let top = 100;
  editor.state.doc.forEach(node => {
    const dom = view.nodeDOM(position);
    let bottom = top + 40;
    if (dom instanceof HTMLElement) {
      const items = dom.querySelectorAll('li');
      if (items.length > 0) {
        bottom = top + 30 * items.length;
        items.forEach((item, index) => {
          const depth = Number(item.parentElement?.closest('li') ? 1 : 0);
          const nested = item.querySelectorAll('li').length;
          setRect(item, {
            top: top + 30 * index,
            bottom: top + 30 * (index + 1 + nested),
            left: LAYOUT_LEFT + 24 * (depth + 1)
          });
        });
        dom.querySelectorAll('ul, ol').forEach(list => {
          const depth = list.parentElement?.closest('li') ? 1 : 0;
          const first = list.querySelector('li');
          const firstTop = first ? first.getBoundingClientRect().top : top;
          setRect(list, {
            top: firstTop,
            bottom: firstTop + 30 * list.querySelectorAll('li').length,
            left: LAYOUT_LEFT + 24 * depth
          });
        });
      }
      setRect(dom, { top, bottom });
    }
    top = bottom + 10;
    position += node.nodeSize;
  });
}

/** Top of top-level block `index` when every block before it is one row. */
export function layoutRowTop(index: number): number {
  return 100 + 50 * index;
}

/**
 * Makes (`top`, `left`) the origin of the editor's fixed coordinates, as a
 * size container above it does in older WebKit (`fixed-overlay-offset.ts`).
 */
export function fixedOriginAt(
  editor: Editor,
  origin: { top: number; left: number }
): void {
  const { parentElement } = editor.view.dom;
  parentElement
    ?.querySelectorAll(`.${FIXED_OVERLAY_PROBE_CLASS}`)
    .forEach(probe =>
      setRect(probe, {
        top: origin.top,
        bottom: origin.top,
        left: origin.left,
        right: origin.left
      })
    );
}

export async function nextFrame(): Promise<void> {
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
}

/** The mouse moving to (x, y), then the next frame (the handle follows it). */
export async function hoverAt(x: number, y: number): Promise<void> {
  document.dispatchEvent(
    new MouseEvent('mousemove', { clientX: x, clientY: y, bubbles: true })
  );
  await nextFrame();
}

/** A primary-button pointer event at (x, y). */
export function pointer(type: string, x: number, y: number): PointerEvent {
  return new PointerEvent(type, {
    clientX: x,
    clientY: y,
    button: 0,
    pointerId: 1,
    bubbles: true,
    cancelable: true
  });
}
