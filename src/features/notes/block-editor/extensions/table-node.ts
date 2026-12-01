import { Extension, mergeAttributes } from '@tiptap/core';
import type { Editor, KeyboardShortcutCommand } from '@tiptap/core';
import {
  Table,
  TableCell,
  TableHeader,
  TableRow
} from '@tiptap/extension-table';
import type { TableOptions } from '@tiptap/extension-table';
import { closeHistory } from '@tiptap/pm/history';
import { Slice } from '@tiptap/pm/model';
import type {
  Fragment,
  Node as ProseMirrorNode,
  ResolvedPos
} from '@tiptap/pm/model';
import { Plugin, PluginKey, Selection, TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { CellSelection, TableMap } from '@tiptap/pm/tables';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import {
  FORMATTING_SHORTCUTS,
  FORMATTING_SHORTCUT_IDS
} from '../../editor/formatting-shortcuts';
import type { FormattingShortcutId } from '../../editor/formatting-shortcuts';
import type { TableAlignment } from '../../model/markdown-table';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './block-editor-runtime';
import type { BlockEditorRuntime } from './block-editor-runtime';
import { BLOCK_NODES } from './block-schema';
import { TableColumnsView } from './table-column-resize';
import {
  appendTableRowTransaction,
  deleteLastTableRow,
  isEmptyBodyRow
} from './table-rows';

/**
 * GFM tables as real ProseMirror tables (`@tiptap/extension-table`, which
 * brings `prosemirror-tables`: the table map, cell selections, table
 * normalization): a header row, then body rows. A cell holds one line of
 * inline content, read and written like a paragraph's (marks, links,
 * wiki-links); line breaks and images never go into a cell. Typing in a
 * cell edits the note like any text (autosave, undo).
 *
 * The table keeps the Markdown it was written as (`markdown`): it is written
 * back as is while its cells (as Markdown) are unchanged, otherwise it is
 * regenerated (`block-markdown-renderer.ts`). Column alignment is each
 * cell's `align`, shown with the Live editor's `cm-lp-align-*` classes.
 * Column widths are the table's `columnWidths` (from the note's
 * `<!-- table-widths: … -->` line, kept as written in `widthsComment`),
 * drawn and resized by its node view (`table-column-resize.ts`).
 *
 * Keys in a cell (`TableKeys`): Tab / Shift+Tab move through the cells in
 * reading order; Tab in the last cell adds a row and goes to its first
 * cell, Shift+Tab leaves the table before its first cell. Enter moves to
 * the cell below; in the last row it adds a row (caret in the same
 * column), and in an empty last body row it removes that row and leaves
 * the table, like Enter on an empty list item. Arrows cross cell edges and
 * leave the table past its edges; Shift+Enter, `⌘Enter`, block formatting
 * shortcuts and Backspace / Delete at a cell's edge do nothing. Rows are
 * added and removed by `table-rows.ts` (also the "+" bar under the table).
 */

/** A cell's content: text, wiki-link and link chips (no line breaks, no images). */
const CELL_CONTENT = `(${BLOCK_NODES.text} | ${BLOCK_NODES.wikilink} | ${BLOCK_NODES.linkChip})*`;

const ALIGNMENT_CLASS_PREFIX = 'cm-lp-align-';

function alignmentOf(value: unknown): TableAlignment {
  return value === 'left' || value === 'center' || value === 'right'
    ? value
    : null;
}

/**
 * Cell attributes: the spans `prosemirror-tables` needs (never rendered;
 * Markdown tables have none), the column alignment as a class, and the mark
 * nesting order of the cell's Markdown (`markOrder`, as for paragraphs).
 */
function cellAttributes() {
  return {
    colspan: { default: 1, rendered: false },
    rowspan: { default: 1, rendered: false },
    colwidth: { default: null, rendered: false },
    align: {
      default: null,
      parseHTML: (element: HTMLElement) =>
        alignmentOf(
          [...element.classList]
            .find(name => name.startsWith(ALIGNMENT_CLASS_PREFIX))
            ?.slice(ALIGNMENT_CLASS_PREFIX.length)
        ),
      renderHTML: (attributes: Record<string, unknown>) => {
        const alignment = alignmentOf(attributes.align);
        return alignment
          ? { class: `${ALIGNMENT_CLASS_PREFIX}${alignment}` }
          : {};
      }
    },
    markOrder: { default: null, rendered: false }
  };
}

/** Spellcheck is off in table cells, as in Live (P-EDIT-02). */
const CELL_DOM_ATTRIBUTES = { spellcheck: 'false' };

export const TableHeaderNode = TableHeader.extend({
  name: BLOCK_NODES.tableHeader,

  content: CELL_CONTENT,

  addAttributes() {
    return cellAttributes();
  },

  renderHTML({ HTMLAttributes }) {
    return ['th', mergeAttributes(HTMLAttributes, CELL_DOM_ATTRIBUTES), 0];
  }
});

export const TableCellNode = TableCell.extend({
  name: BLOCK_NODES.tableCell,

  content: CELL_CONTENT,

  addAttributes() {
    return cellAttributes();
  },

  renderHTML({ HTMLAttributes }) {
    return ['td', mergeAttributes(HTMLAttributes, CELL_DOM_ATTRIBUTES), 0];
  }
});

export const TableRowNode = TableRow.extend({
  name: BLOCK_NODES.tableRow,

  // Between two cells is no place for a gap cursor.
  allowGapCursor: false,

  addAttributes() {
    return {
      /** The row's tint (`model/table-style.ts`): it moves with the row. */
      tint: { default: null, rendered: false }
    };
  }
});

export interface TableNodeOptions extends TableOptions {
  /** Copy of the column resize line and of the add-row bar. */
  runtime: BlockEditorRuntime;
}

export const TableNode = Table.extend<TableNodeOptions>({
  name: BLOCK_NODES.table,

  allowGapCursor: false,

  addOptions() {
    return {
      HTMLAttributes: {},
      // `prosemirror-tables` column resizing writes `colwidth` on cells and
      // style attributes: the widths are the table's own (`columnWidths`).
      resizable: false,
      renderWrapper: false,
      handleWidth: 5,
      cellMinWidth: 25,
      View: null,
      lastColumnResizable: false,
      // The block handle selects the table as one block.
      allowTableNodeSelection: true,
      runtime: HEADLESS_BLOCK_EDITOR_RUNTIME
    };
  },

  addAttributes() {
    return {
      /** The table as written (`''` for a table made in the editor). */
      markdown: { default: '', rendered: false },
      /** Column widths in px (`null`: `auto`), one per column; `null`: none. */
      columnWidths: { default: null, rendered: false },
      /** The `<!-- table-widths: … -->` line as written (`''`: none). */
      widthsComment: { default: '', rendered: false },
      /** The first row shows as a header (GFM writes it as one either way). */
      headerRow: { default: true, rendered: false },
      /** The first column shows as a header. */
      headerColumn: { default: false, rendered: false },
      /** Column tints (`model/table-style.ts`), one per column; `null`: none. */
      columnTints: { default: null, rendered: false },
      /** The `<!-- table-style: … -->` line as written (`''`: none). */
      styleComment: { default: '', rendered: false },
      /** Both comments were written with the style line first. */
      isStyleFirst: { default: false, rendered: false }
    };
  },

  /** The Live editor's table box: `div.cm-lp-table > table` (no inline styles). */
  renderHTML() {
    return ['div', { class: 'cm-lp-table' }, ['table', ['tbody', 0]]];
  },

  /** The same box with its `<colgroup>`, column resize line and add-row bar. */
  addNodeView() {
    const { runtime } = this.options;
    return ({ node, view, getPos }) =>
      new TableColumnsView(node, view, getPos, {
        columnResize: runtime.tableColumnResizeLabel,
        addRow: runtime.tableAddRowLabel,
        addRowTitle: runtime.tableAddRowTitle
      });
  },

  addKeyboardShortcuts() {
    // Tab and Shift+Tab are the cells' own (`TableKeys`, which adds the
    // GFM body row Tab in the last cell needs).
    const inherited = this.parent?.() ?? {};
    return Object.fromEntries(
      Object.entries(inherited).filter(
        ([key]) => key !== 'Tab' && key !== 'Shift-Tab'
      )
    );
  }
});

/* ------------------------------------------------------------------ */
/* Cells and the selection                                             */
/* ------------------------------------------------------------------ */

const CELL_NAMES: ReadonlySet<string> = new Set([
  BLOCK_NODES.tableHeader,
  BLOCK_NODES.tableCell
]);

export function isTableCellNode(node: ProseMirrorNode): boolean {
  return CELL_NAMES.has(node.type.name);
}

/** Depth of the table cell holding `$position`, if any. */
function cellDepthOf($position: ResolvedPos): number | null {
  for (let depth = $position.depth; depth > 0; depth -= 1) {
    if (isTableCellNode($position.node(depth))) {
      return depth;
    }
  }
  return null;
}

/** Whether the selection is inside table cells (either end), or selects cells. */
export function isSelectionInTable(state: EditorState): boolean {
  const { selection } = state;
  return (
    selection instanceof CellSelection ||
    cellDepthOf(selection.$from) !== null ||
    cellDepthOf(selection.$to) !== null
  );
}

/** A cell, where it is in its table, and the table. */
interface CellPlace {
  table: ProseMirrorNode;
  /** Position before the table. */
  tablePosition: number;
  map: TableMap;
  row: number;
  column: number;
}

function cellPlaceAt(
  doc: ProseMirrorNode,
  cellPosition: number
): CellPlace | null {
  const $cell = doc.resolve(cellPosition);
  const table = $cell.depth >= 1 ? $cell.node($cell.depth - 1) : null;
  if (!table || table.type.name !== BLOCK_NODES.table) {
    return null;
  }
  const tableStart = $cell.start($cell.depth - 1);
  const map = TableMap.get(table);
  const rect = map.findCell(cellPosition - tableStart);
  return {
    table,
    tablePosition: $cell.before($cell.depth - 1),
    map,
    row: rect.top,
    column: rect.left
  };
}

/** The cell the selection's head is in (a cell selection's head cell). */
function selectedCellPlace(state: EditorState): CellPlace | null {
  const { selection } = state;
  if (selection instanceof CellSelection) {
    return cellPlaceAt(state.doc, selection.$headCell.pos);
  }
  const depth = cellDepthOf(selection.$head);
  return depth === null
    ? null
    : cellPlaceAt(state.doc, selection.$head.before(depth));
}

/** Document position before the cell at `row`, `column` (`null`: none). */
function cellPositionAt(
  place: CellPlace,
  row: number,
  column: number
): number | null {
  const { map } = place;
  if (row < 0 || row >= map.height || column < 0 || column >= map.width) {
    return null;
  }
  return place.tablePosition + 1 + map.map[row * map.width + column];
}

/** Cell positions in reading order (header first), then the place's own index. */
function readingOrder(place: CellPlace): { cells: number[]; index: number } {
  const cells = [...new Set(place.map.map)].map(
    offset => place.tablePosition + 1 + offset
  );
  const own = cellPositionAt(place, place.row, place.column);
  return { cells, index: own === null ? -1 : cells.indexOf(own) };
}

type Dispatch = (transaction: Transaction) => void;

const CARET_AT = { start: 'start', end: 'end' } as const;

type CaretAt = (typeof CARET_AT)[keyof typeof CARET_AT];

/** Puts the caret at the start or end of the cell at `cellPosition`. */
function caretInCell(
  state: EditorState,
  dispatch: Dispatch,
  cellPosition: number,
  at: CaretAt
): boolean {
  const cell = state.doc.nodeAt(cellPosition);
  if (!cell) {
    return false;
  }
  const position =
    at === CARET_AT.start
      ? cellPosition + 1
      : cellPosition + 1 + cell.content.size;
  dispatch(
    state.tr
      .setSelection(TextSelection.create(state.doc, position))
      .scrollIntoView()
  );
  return true;
}

/**
 * Puts the caret of `transaction` past the table at `tablePosition`: into
 * the block right after it, or into a new empty paragraph there when that
 * block holds no text (or there is none). `false` when it cannot.
 */
function caretPastTable(
  transaction: Transaction,
  tablePosition: number
): boolean {
  const { doc } = transaction;
  const table = doc.nodeAt(tablePosition);
  if (!table) {
    return false;
  }
  const after = tablePosition + table.nodeSize;
  const next = doc.resolve(after).nodeAfter;
  const inside = next ? Selection.findFrom(doc.resolve(after), 1, true) : null;
  if (next && inside && inside.to <= after + next.nodeSize) {
    transaction.setSelection(inside);
    return true;
  }
  const paragraph = doc.type.schema.nodes[BLOCK_NODES.paragraph];
  if (!paragraph) {
    return false;
  }
  transaction.insert(after, paragraph.create());
  transaction.setSelection(TextSelection.create(transaction.doc, after + 1));
  return true;
}

/**
 * Enter in an empty last body row: the row goes and the caret leaves the
 * table forward (`caretPastTable`), as one undo step.
 */
function removeEmptyLastRow(
  state: EditorState,
  dispatch: Dispatch,
  place: CellPlace
): boolean {
  const transaction = state.tr;
  if (
    !deleteLastTableRow(transaction, place.tablePosition) ||
    !caretPastTable(transaction, place.tablePosition)
  ) {
    return false;
  }
  dispatch(closeHistory(transaction.scrollIntoView()));
  return true;
}

/** Tab in the last cell / Enter in the last row: a new row, caret in its cell at `column`. */
function appendRow(
  state: EditorState,
  dispatch: Dispatch,
  place: CellPlace,
  column: number
): boolean {
  const transaction = appendTableRowTransaction(
    state,
    place.tablePosition,
    column
  );
  if (!transaction) {
    return false;
  }
  dispatch(transaction);
  return true;
}

/** The selection just past the table (`1`) or just before it (`-1`), if any. */
function selectionOutside(
  state: EditorState,
  place: CellPlace,
  direction: 1 | -1
): Selection | null {
  const edge =
    direction > 0
      ? place.tablePosition + place.table.nodeSize
      : place.tablePosition;
  return Selection.findFrom(state.doc.resolve(edge), direction);
}

/**
 * Tab (`1`) / Shift+Tab (`-1`): the next / previous cell. Tab in the last
 * cell adds a row and goes to its first cell (Word, Google Docs); Shift+Tab
 * in the first cell leaves the table backward.
 */
function moveByTab(
  state: EditorState,
  dispatch: Dispatch,
  direction: 1 | -1
): boolean {
  const place = selectedCellPlace(state);
  if (!place) {
    return false;
  }
  const { cells, index } = readingOrder(place);
  const target = index === -1 ? undefined : cells[index + direction];
  if (target !== undefined) {
    return caretInCell(state, dispatch, target, CARET_AT.end);
  }
  if (direction > 0) {
    appendRow(state, dispatch, place, 0);
  } else {
    const before = selectionOutside(state, place, -1);
    if (before) {
      dispatch(state.tr.setSelection(before).scrollIntoView());
    }
  }
  // Tab never moves focus out of the note.
  return true;
}

/**
 * Enter: the cell below (caret at its end). In the last row: a new row
 * (caret in the same column); in an empty last body row: that row goes and
 * the caret leaves the table (Enter on an empty list item).
 */
function moveByEnter(state: EditorState, dispatch: Dispatch): boolean {
  const place = selectedCellPlace(state);
  if (!place) {
    return false;
  }
  const below = cellPositionAt(place, place.row + 1, place.column);
  if (below !== null) {
    return caretInCell(state, dispatch, below, CARET_AT.end);
  }
  if (isEmptyBodyRow(place.table, place.row)) {
    return removeEmptyLastRow(state, dispatch, place);
  }
  return appendRow(state, dispatch, place, place.column);
}

/** The caret (an empty text selection) in a cell, with its place. */
function caretCell(state: EditorState): {
  place: CellPlace;
  offset: number;
  size: number;
} | null {
  const { selection } = state;
  if (!(selection instanceof TextSelection) || !selection.empty) {
    return null;
  }
  const { $head } = selection;
  if (!isTableCellNode($head.parent)) {
    return null;
  }
  const place = cellPlaceAt(state.doc, $head.before());
  return place
    ? { place, offset: $head.parentOffset, size: $head.parent.content.size }
    : null;
}

/**
 * ArrowLeft (`-1`) at a cell's start / ArrowRight (`1`) at its end: the
 * previous cell's end / the next cell's start in reading order; past the
 * first / last cell, the caret leaves the table.
 */
function moveHorizontally(
  state: EditorState,
  dispatch: Dispatch,
  direction: 1 | -1
): boolean {
  const caret = caretCell(state);
  if (!caret || caret.offset !== (direction > 0 ? caret.size : 0)) {
    return false;
  }
  const { cells, index } = readingOrder(caret.place);
  const target = index === -1 ? undefined : cells[index + direction];
  if (target !== undefined) {
    return caretInCell(
      state,
      dispatch,
      target,
      direction > 0 ? CARET_AT.start : CARET_AT.end
    );
  }
  const outside = selectionOutside(state, caret.place, direction);
  if (!outside) {
    return false;
  }
  dispatch(state.tr.setSelection(outside).scrollIntoView());
  return true;
}

/** Whether the caret is on the first (`-1`) / last (`1`) line of its cell. */
function isAtCellEdge(view: EditorView, direction: 1 | -1): boolean {
  try {
    return view.endOfTextblock(direction > 0 ? 'down' : 'up');
  } catch {
    return true;
  }
}

/** The column of `row` whose cell spans the screen x `left` (`0` when unknown). */
function columnAtX(
  view: EditorView,
  place: CellPlace,
  row: number,
  left: number | null
): number {
  if (left === null) {
    return 0;
  }
  const { map } = place;
  for (let column = 0; column < map.width; column += 1) {
    const position = cellPositionAt(place, row, column);
    const dom = position === null ? null : view.nodeDOM(position);
    if (!(dom instanceof HTMLElement)) {
      continue;
    }
    const rect = dom.getBoundingClientRect();
    if (left < rect.right || column === map.width - 1) {
      return column;
    }
  }
  return 0;
}

/**
 * ArrowDown (`1`) on the last line of a text block right above a table /
 * ArrowUp (`-1`) on the first line of one right below it: the caret goes
 * into the header / last row, in the column under the caret.
 */
function enterTableVertically(view: EditorView, direction: 1 | -1): boolean {
  const { state } = view;
  const { selection } = state;
  if (!(selection instanceof TextSelection) || !selection.empty) {
    return false;
  }
  const { $head } = selection;
  if (
    !$head.parent.isTextblock ||
    $head.depth === 0 ||
    !isAtCellEdge(view, direction)
  ) {
    return false;
  }
  const edge = direction > 0 ? $head.after() : $head.before();
  const $edge = state.doc.resolve(edge);
  const table = direction > 0 ? $edge.nodeAfter : $edge.nodeBefore;
  if (!table || table.type.name !== BLOCK_NODES.table) {
    return false;
  }
  const tablePosition = direction > 0 ? edge : edge - table.nodeSize;
  const map = TableMap.get(table);
  const row = direction > 0 ? 0 : map.height - 1;
  const place: CellPlace = { table, tablePosition, map, row, column: 0 };
  let left: number | null = null;
  try {
    left = view.coordsAtPos($head.pos).left;
  } catch {
    left = null;
  }
  const target = cellPositionAt(place, row, columnAtX(view, place, row, left));
  return (
    target !== null &&
    caretInCell(
      state,
      transaction => view.dispatch(transaction),
      target,
      direction > 0 ? CARET_AT.start : CARET_AT.end
    )
  );
}

/**
 * ArrowUp (`-1`) / ArrowDown (`1`) on a cell's first / last line: the cell
 * above (caret at its end) / below (caret at its start) in the same column;
 * from the header / last row, the caret leaves the table. From the text
 * right above / below a table, the caret enters it.
 */
function moveVertically(view: EditorView, direction: 1 | -1): boolean {
  const { state } = view;
  const caret = caretCell(state);
  if (!caret) {
    return enterTableVertically(view, direction);
  }
  if (!isAtCellEdge(view, direction)) {
    return false;
  }
  const dispatch: Dispatch = transaction => view.dispatch(transaction);
  const { place } = caret;
  const target = cellPositionAt(place, place.row + direction, place.column);
  if (target !== null) {
    return caretInCell(
      state,
      dispatch,
      target,
      direction > 0 ? CARET_AT.start : CARET_AT.end
    );
  }
  const outside = selectionOutside(state, place, direction);
  if (!outside) {
    return false;
  }
  dispatch(state.tr.setSelection(outside).scrollIntoView());
  return true;
}

/** Backspace / Delete at a cell's start / end: nothing (cells never merge). */
function isAtCellBoundary(state: EditorState, direction: 1 | -1): boolean {
  const caret = caretCell(state);
  return caret !== null && caret.offset === (direction > 0 ? caret.size : 0);
}

/** Formatting shortcuts that change blocks: nothing inside a table. */
const BLOCK_SHORTCUT_IDS: ReadonlySet<FormattingShortcutId> = new Set([
  FORMATTING_SHORTCUT_IDS.heading1,
  FORMATTING_SHORTCUT_IDS.heading2,
  FORMATTING_SHORTCUT_IDS.heading3,
  FORMATTING_SHORTCUT_IDS.bulletList,
  FORMATTING_SHORTCUT_IDS.orderedList,
  FORMATTING_SHORTCUT_IDS.taskList,
  FORMATTING_SHORTCUT_IDS.quote,
  FORMATTING_SHORTCUT_IDS.toggleTask
]);

/**
 * Text that a horizontal rule input rule (`---`, `___ `, `*** `) turns
 * into a rule: typed at the start of a cell it stays text (a rule cannot
 * go into a table).
 */
const RULE_INPUT_PATTERN = /^(?:---|—-|___\s|\*\*\*\s)$/;

/** Inline content of the single table cell a copied slice lies in, if any. */
function copiedCellContent(slice: Slice): Fragment | null {
  let content = slice.content;
  let open = Math.min(slice.openStart, slice.openEnd);
  while (open > 0 && content.childCount === 1) {
    const node = content.firstChild;
    if (!node || node.isTextblock) {
      return node && isTableCellNode(node) ? node.content : null;
    }
    content = node.content;
    open -= 1;
  }
  return null;
}

const tableCellsKey = new PluginKey('tableCells');

const ACTIVE_CELL_CLASS = 'block-editor__active-cell';

/** The cell holding the text selection gets a quiet wash (CSS, while focused). */
function activeCellDecorations(state: EditorState): DecorationSet | null {
  const { selection } = state;
  if (!(selection instanceof TextSelection)) {
    return null;
  }
  const depth = cellDepthOf(selection.$from);
  if (depth === null || !selection.$from.sameParent(selection.$to)) {
    return null;
  }
  const position = selection.$from.before(depth);
  const cell = selection.$from.node(depth);
  return DecorationSet.create(state.doc, [
    Decoration.node(position, position + cell.nodeSize, {
      class: ACTIVE_CELL_CLASS
    })
  ]);
}

/** Whether the selection (both ends) is inside table cells, or selects cells. */
function isSelectionInCells(state: EditorState): boolean {
  const { selection } = state;
  return (
    selection instanceof CellSelection ||
    (cellDepthOf(selection.$from) !== null &&
      cellDepthOf(selection.$to) !== null)
  );
}

function runCommand(
  editor: Editor,
  command: (state: EditorState, dispatch: Dispatch) => boolean
): boolean {
  return command(editor.state, transaction =>
    editor.view.dispatch(transaction)
  );
}

/**
 * The keys of a table cell (after the `[[` and `/` menus, before the
 * formatting keys), the active cell's wash, typed rules kept as text, and
 * text copied inside a cell as inline content (not a one-cell table).
 */
export const TableKeys = Extension.create({
  name: 'tableKeys',

  // After the `[[` and `/` menus (1100), before the formatting keys (1000).
  priority: 1060,

  addKeyboardShortcuts() {
    const { editor } = this;
    const isInTable = () => isSelectionInTable(editor.state);
    const whenInTable =
      (command: (state: EditorState, dispatch: Dispatch) => boolean) => () =>
        isInTable() && runCommand(editor, command);
    const bindings: Record<string, KeyboardShortcutCommand> = {
      Tab: whenInTable((state, dispatch) => moveByTab(state, dispatch, 1)),
      'Shift-Tab': whenInTable((state, dispatch) =>
        moveByTab(state, dispatch, -1)
      ),
      Enter: whenInTable(moveByEnter),
      // A cell has no line breaks.
      'Shift-Enter': () => isSelectionInCells(editor.state),
      ArrowLeft: () =>
        runCommand(editor, (state, dispatch) =>
          moveHorizontally(state, dispatch, -1)
        ),
      ArrowRight: () =>
        runCommand(editor, (state, dispatch) =>
          moveHorizontally(state, dispatch, 1)
        ),
      ArrowUp: () => moveVertically(editor.view, -1),
      ArrowDown: () => moveVertically(editor.view, 1)
    };
    for (const key of [
      'Backspace',
      'Mod-Backspace',
      'Alt-Backspace',
      'Shift-Backspace'
    ]) {
      bindings[key] = () => isAtCellBoundary(editor.state, -1);
    }
    for (const key of ['Delete', 'Mod-Delete', 'Alt-Delete']) {
      bindings[key] = () => isAtCellBoundary(editor.state, 1);
    }
    for (const shortcut of FORMATTING_SHORTCUTS) {
      if (BLOCK_SHORTCUT_IDS.has(shortcut.id)) {
        bindings[shortcut.key] = isInTable;
      }
    }
    return bindings;
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: tableCellsKey,
        props: {
          decorations: activeCellDecorations,
          handleTextInput: (view, from, to, text) => {
            const $from = view.state.doc.resolve(from);
            if (!isTableCellNode($from.parent)) {
              return false;
            }
            const before = $from.parent.textBetween(
              0,
              $from.parentOffset,
              undefined,
              '\uFFFC'
            );
            if (!RULE_INPUT_PATTERN.test(`${before}${text}`)) {
              return false;
            }
            view.dispatch(view.state.tr.insertText(text, from, to));
            return true;
          },
          transformCopied: slice => {
            const content = copiedCellContent(slice);
            return content ? new Slice(content, 0, 0) : slice;
          }
        }
      })
    ];
  }
});
