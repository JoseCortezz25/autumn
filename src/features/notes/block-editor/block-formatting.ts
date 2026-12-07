import type { Editor } from '@tiptap/core';
import type { Mark, MarkType, Node as ProseMirrorNode } from '@tiptap/pm/model';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import type { Transaction } from '@tiptap/pm/state';
import { liftListItem } from '@tiptap/pm/schema-list';
import { findWrapping, liftTarget } from '@tiptap/pm/transform';
import {
  LIST_KINDS,
  activeFormats as sourceActiveFormats,
  activeHighlightColor as sourceActiveHighlightColor,
  removeHighlight as sourceRemoveHighlight,
  removeTextColor as sourceRemoveTextColor,
  toggleBlockquote as sourceToggleBlockquote,
  toggleHeading as sourceToggleHeading,
  toggleHighlight as sourceToggleHighlight,
  toggleInlineFormat as sourceToggleInlineFormat,
  toggleList as sourceToggleList,
  toggleTextColor as sourceToggleTextColor
} from '../editor/formatting-transforms';
import type {
  FormatState,
  FormattingEdit,
  InlineFormat,
  ListKind
} from '../editor/formatting-transforms';
import {
  DEFAULT_HIGHLIGHT_COLOR,
  isHighlightColor
} from '../editor/highlight-syntax';
import type { HighlightColor } from '../editor/highlight-syntax';
import {
  getLastHighlightColor,
  setLastHighlightColor
} from '../editor/last-highlight-color';
import { setLastTextColor } from '../editor/last-text-color';
import { taskToggleChange } from '../editor/live-preview-plan';
import { BLOCK_MARKS, BLOCK_NODES } from './extensions/block-schema';
import type { BlockMarkName } from './extensions/block-schema';
import { isTableCellNode } from './extensions/table-node';
import { runSourceTransform, sourceContextOf } from './source-text-bridge';
import type { SourceEdit } from './source-text-bridge';

/**
 * The formatting commands of the block editor, with the Live editor's
 * semantics (`formatting-transforms.ts`): the shortcuts, the selection
 * toolbar and the `/` menu all run these.
 *
 * - Rich text: marks and blocks. A caret inside a word formats the word; a
 *   caret outside words formats what is typed next; formatted text under
 *   the selection is unformatted as a whole (Live removes the markers of
 *   the whole span). Inline formats skip the whitespace at the edges of
 *   each block, so `** text**` is never written.
 * - Source text (fenced code, Markdown kept as source): the Live editor's
 *   own transforms on its characters (`source-text-bridge.ts`).
 */

type Dispatch = ((transaction: Transaction) => void) | undefined;

const INLINE_MARK_NAMES: Record<InlineFormat, BlockMarkName> = {
  bold: BLOCK_MARKS.bold,
  italic: BLOCK_MARKS.italic,
  strike: BLOCK_MARKS.strike,
  underline: BLOCK_MARKS.underline,
  code: BLOCK_MARKS.code
};

const WORD_CHAR = /[\p{L}\p{N}_]/u;
/** One character per inline atom, so text offsets are positions. */
const ATOM_CHAR = '￼';
const LIST_ITEMS: ReadonlySet<string> = new Set([
  BLOCK_NODES.listItem,
  BLOCK_NODES.taskItem
]);
const LISTS: ReadonlySet<string> = new Set([
  BLOCK_NODES.bulletList,
  BLOCK_NODES.orderedList,
  BLOCK_NODES.taskList
]);

export interface DocumentRange {
  from: number;
  to: number;
}

function dispatchOf(editor: Editor): Dispatch {
  return transaction => editor.view.dispatch(transaction);
}

function fromSourceEdit(edit: FormattingEdit | null): SourceEdit | null {
  return edit ? { changes: edit.changes, selection: edit.selection } : null;
}

/* ------------------------------------------------------------------ */
/* Text geometry                                                       */
/* ------------------------------------------------------------------ */

/**
 * The selection's text in each rich text block it touches, without the
 * whitespace at either end (Live's `lineSegments`).
 */
export function selectionSegments(
  doc: ProseMirrorNode,
  from: number,
  to: number
): DocumentRange[] {
  const segments: DocumentRange[] = [];
  doc.nodesBetween(from, to, (node, position) => {
    if (!node.isTextblock) {
      return true;
    }
    if (node.type.spec.code) {
      return false;
    }
    const contentStart = position + 1;
    let start = Math.max(from, contentStart);
    let end = Math.min(to, contentStart + node.content.size);
    const text = node.textBetween(0, node.content.size, undefined, ATOM_CHAR);
    while (start < end && /\s/.test(text[start - contentStart] ?? '')) {
      start += 1;
    }
    while (end > start && /\s/.test(text[end - 1 - contentStart] ?? '')) {
      end -= 1;
    }
    if (start < end) {
      segments.push({ from: start, to: end });
    }
    return false;
  });
  return segments;
}

/**
 * `selectionSegments` of every range of the selection: one for a text
 * selection, one per cell for a table cell selection.
 */
function segmentsOfSelection(state: EditorState): DocumentRange[] {
  return state.selection.ranges.flatMap(range =>
    selectionSegments(state.doc, range.$from.pos, range.$to.pos)
  );
}

/** The word touching `position` in its text block (Live's `wordAt`). */
export function wordRangeAt(
  doc: ProseMirrorNode,
  position: number
): DocumentRange | null {
  const $position = doc.resolve(position);
  const block = $position.parent;
  if (!block.isTextblock) {
    return null;
  }
  const text = block.textBetween(0, block.content.size, undefined, ATOM_CHAR);
  let from = $position.parentOffset;
  let to = from;
  while (from > 0 && WORD_CHAR.test(text[from - 1])) {
    from -= 1;
  }
  while (to < text.length && WORD_CHAR.test(text[to])) {
    to += 1;
  }
  const start = $position.start();
  return from === to ? null : { from: start + from, to: start + to };
}

function isMarkable(node: ProseMirrorNode): boolean {
  return (
    node.isInline && (node.isText || node.type.name !== BLOCK_NODES.hardBreak)
  );
}

/**
 * Runs of inline content carrying a mark of `type` in the text block that
 * holds `position`, as document ranges.
 */
function markRunsIn(
  doc: ProseMirrorNode,
  position: number,
  type: MarkType
): DocumentRange[] {
  const $position = doc.resolve(position);
  const block = $position.parent;
  const start = $position.start();
  const runs: DocumentRange[] = [];
  let current: DocumentRange | null = null;
  block.forEach((child, offset) => {
    const has = isMarkable(child) && type.isInSet(child.marks) !== undefined;
    if (has) {
      const from = start + offset;
      const to = from + child.nodeSize;
      if (current && current.to === from) {
        current.to = to;
      } else {
        current = { from, to };
        runs.push(current);
      }
    } else {
      current = null;
    }
  });
  return runs;
}

/** The run of `type` around a caret (touching it from either side). */
function markRunAtCaret(
  doc: ProseMirrorNode,
  position: number,
  type: MarkType
): DocumentRange | null {
  return (
    markRunsIn(doc, position, type).find(
      run => run.from <= position && position <= run.to
    ) ?? null
  );
}

/** Runs of `type` that intersect any of `segments` (whole runs). */
function markRunsTouching(
  doc: ProseMirrorNode,
  segments: ReadonlyArray<DocumentRange>,
  type: MarkType
): DocumentRange[] {
  const runs: DocumentRange[] = [];
  const seen = new Set<string>();
  for (const segment of segments) {
    for (const run of markRunsIn(doc, segment.from, type)) {
      const key = `${run.from}:${run.to}`;
      if (run.from < segment.to && run.to > segment.from && !seen.has(key)) {
        seen.add(key);
        runs.push(run);
      }
    }
  }
  return runs;
}

/** The marks of `type` on the markable content of `segments` (`null`: some lack it). */
function marksCovering(
  doc: ProseMirrorNode,
  segments: ReadonlyArray<DocumentRange>,
  type: MarkType
): Mark[] | null {
  const marks: Mark[] = [];
  let isCovered = segments.length > 0;
  for (const segment of segments) {
    doc.nodesBetween(segment.from, segment.to, node => {
      if (!isMarkable(node)) {
        return true;
      }
      const mark = type.isInSet(node.marks);
      if (mark) {
        marks.push(mark);
      } else {
        isCovered = false;
      }
      return false;
    });
  }
  return isCovered && marks.length > 0 ? marks : null;
}

/** Marks at a caret: typed-next marks, otherwise those of the text before. */
function caretMarks(state: EditorState): readonly Mark[] {
  return state.storedMarks ?? state.selection.$from.marks();
}

/* ------------------------------------------------------------------ */
/* Inline formats                                                      */
/* ------------------------------------------------------------------ */

/** The mark of `type` on the content of `run`. */
function markOfRun(
  doc: ProseMirrorNode,
  run: DocumentRange,
  type: MarkType
): Mark | null {
  return type.isInSet(doc.nodeAt(run.from)?.marks ?? []) ?? null;
}

/**
 * Toggles `type` at a caret, as Live's `⌘B` does at a cursor: formatted
 * text touching the caret is unformatted as a whole, a word under the
 * caret is formatted, otherwise the next typed text is. After an explicit
 * toggle at this caret (stored marks), it toggles that again.
 */
function toggleMarkAtCaret(
  state: EditorState,
  type: MarkType,
  attrs: Record<string, unknown> | null
): Transaction | null {
  const { $from, from } = state.selection;
  if (!$from.parent.isTextblock || !$from.parent.type.allowsMarkType(type)) {
    return null;
  }
  const transaction = state.tr;
  if (state.storedMarks) {
    return type.isInSet(state.storedMarks)
      ? transaction.removeStoredMark(type)
      : transaction.addStoredMark(type.create(attrs));
  }
  const run = markRunAtCaret(state.doc, from, type);
  if (run) {
    return transaction.removeMark(run.from, run.to, type);
  }
  const word = wordRangeAt(state.doc, from);
  if (word) {
    return transaction.addMark(word.from, word.to, type.create(attrs));
  }
  return transaction.addStoredMark(type.create(attrs));
}

/**
 * Bold, italic, strikethrough, underline or inline code on the selection
 * (`⌘B`, `⌘I`, `⌘⇧X`, `⌘U`, `⌘⇧C` and the toolbar buttons).
 */
export function toggleInlineFormat(
  editor: Editor,
  format: InlineFormat
): boolean {
  const { state } = editor;
  const dispatch = dispatchOf(editor);
  if (sourceContextOf(state)) {
    return runSourceTransform(state, dispatch, source =>
      fromSourceEdit(sourceToggleInlineFormat(source, format))
    );
  }
  const type = state.schema.marks[INLINE_MARK_NAMES[format]];
  if (!type) {
    return false;
  }
  const { empty } = state.selection;
  if (empty) {
    const transaction = toggleMarkAtCaret(state, type, null);
    if (transaction) {
      dispatch?.(transaction);
    }
    return transaction !== null;
  }
  const segments = segmentsOfSelection(state);
  if (segments.length === 0) {
    return false;
  }
  const transaction = state.tr;
  if (marksCovering(state.doc, segments, type)) {
    for (const run of markRunsTouching(state.doc, segments, type)) {
      transaction.removeMark(run.from, run.to, type);
    }
  } else {
    for (const segment of segments) {
      transaction.addMark(segment.from, segment.to, type.create());
    }
  }
  dispatch?.(transaction);
  return true;
}

/* ------------------------------------------------------------------ */
/* Highlights                                                          */
/* ------------------------------------------------------------------ */

/** The color a highlight mark shows (no tag: the default yellow). */
export function highlightColorOfMark(mark: Mark): HighlightColor {
  const color: unknown = mark.attrs.color;
  return typeof color === 'string' && isHighlightColor(color)
    ? color
    : DEFAULT_HIGHLIGHT_COLOR;
}

/** Mark attributes for `color`: the default color is written untagged. */
function highlightAttrs(color: HighlightColor): { color: string | null } {
  return { color: color === DEFAULT_HIGHLIGHT_COLOR ? null : color };
}

/**
 * The color `⌘⇧H` applies: the highlight's own color when the selection
 * (or the caret's run or stored mark) is highlighted in one color, so the
 * shortcut toggles it off instead of recoloring it; otherwise the color
 * last picked in the toolbar.
 */
export function shortcutHighlightColor(state: EditorState): HighlightColor {
  const source = sourceContextOf(state);
  if (source) {
    return sourceActiveHighlightColor(source.state) ?? getLastHighlightColor();
  }
  const type = state.schema.marks[BLOCK_MARKS.highlight];
  if (!type) {
    return getLastHighlightColor();
  }
  const { from, empty } = state.selection;
  if (empty) {
    const run = state.storedMarks
      ? null
      : markRunAtCaret(state.doc, from, type);
    const mark = state.storedMarks
      ? type.isInSet(state.storedMarks)
      : run && markOfRun(state.doc, run, type);
    return mark ? highlightColorOfMark(mark) : getLastHighlightColor();
  }
  const colors = (
    marksCovering(state.doc, segmentsOfSelection(state), type) ?? []
  ).map(highlightColorOfMark);
  const [first] = colors;
  return first && colors.every(color => color === first)
    ? first
    : getLastHighlightColor();
}

/** A mark that paints a palette color: the highlight or the text color. */
interface ColorMarkSpec {
  name: BlockMarkName;
  attrsOf: (color: HighlightColor) => Record<string, unknown>;
  colorOf: (mark: Mark) => HighlightColor | null;
}

/** The color a text color mark paints (`null`: none, never parsed). */
export function textColorOfMark(mark: Mark): HighlightColor | null {
  const color: unknown = mark.attrs.color;
  return typeof color === 'string' && isHighlightColor(color) ? color : null;
}

const HIGHLIGHT_MARK: ColorMarkSpec = {
  name: BLOCK_MARKS.highlight,
  attrsOf: highlightAttrs,
  colorOf: highlightColorOfMark
};

const TEXT_COLOR_MARK: ColorMarkSpec = {
  name: BLOCK_MARKS.textColor,
  attrsOf: color => ({ color }),
  colorOf: textColorOfMark
};

/**
 * Applies `spec` in `color` to the selection. Text already in `color` loses
 * the mark; in another color, only the color changes. The highlight and
 * the text color exclude each other, so adding one replaces the other.
 */
function toggleColorMark(
  editor: Editor,
  spec: ColorMarkSpec,
  color: HighlightColor
): boolean {
  const { state } = editor;
  const dispatch = dispatchOf(editor);
  const type = state.schema.marks[spec.name];
  if (!type) {
    return false;
  }
  const markOf = () => type.create(spec.attrsOf(color));
  const { from, empty, $from } = state.selection;
  const transaction = state.tr;
  if (empty) {
    if (!$from.parent.isTextblock || !$from.parent.type.allowsMarkType(type)) {
      return false;
    }
    const stored = state.storedMarks ? type.isInSet(state.storedMarks) : null;
    const run = state.storedMarks
      ? null
      : markRunAtCaret(state.doc, from, type);
    const runMark = run ? markOfRun(state.doc, run, type) : null;
    const word = wordRangeAt(state.doc, from);
    if (stored && spec.colorOf(stored) === color) {
      transaction.removeStoredMark(type);
    } else if (state.storedMarks) {
      transaction.addStoredMark(markOf());
    } else if (run && runMark) {
      if (spec.colorOf(runMark) === color) {
        transaction.removeMark(run.from, run.to, type);
      } else {
        transaction.addMark(run.from, run.to, markOf());
      }
    } else if (word) {
      transaction.addMark(word.from, word.to, markOf());
    } else {
      transaction.addStoredMark(markOf());
    }
    dispatch?.(transaction);
    return true;
  }
  const segments = segmentsOfSelection(state);
  if (segments.length === 0) {
    return false;
  }
  const marks = marksCovering(state.doc, segments, type);
  const isSameColor =
    marks !== null && marks.every(mark => spec.colorOf(mark) === color);
  if (marks) {
    for (const run of markRunsTouching(state.doc, segments, type)) {
      if (isSameColor) {
        transaction.removeMark(run.from, run.to, type);
      } else {
        transaction.addMark(run.from, run.to, markOf());
      }
    }
  } else {
    for (const segment of segments) {
      transaction.addMark(segment.from, segment.to, markOf());
    }
  }
  dispatch?.(transaction);
  return true;
}

/** Removes the `spec` mark under the selection. */
function removeColorMark(editor: Editor, spec: ColorMarkSpec): boolean {
  const { state } = editor;
  const dispatch = dispatchOf(editor);
  const type = state.schema.marks[spec.name];
  if (!type) {
    return false;
  }
  const { from, to, empty } = state.selection;
  const segments = empty ? [{ from, to }] : segmentsOfSelection(state);
  const runs = empty
    ? [markRunAtCaret(state.doc, from, type)].filter(
        (run): run is DocumentRange => run !== null
      )
    : markRunsTouching(state.doc, segments, type);
  if (runs.length === 0) {
    return false;
  }
  const transaction = state.tr;
  for (const run of runs) {
    transaction.removeMark(run.from, run.to, type);
  }
  dispatch?.(transaction);
  return true;
}

/**
 * Highlights the selection in `color`. Text already in `color` is
 * unhighlighted; in another color, only the color changes. The toolbar
 * swatches pass `color`, which is remembered for `⌘⇧H`; `⌘⇧H` passes none
 * and uses `shortcutHighlightColor`.
 */
export function toggleHighlightFormat(
  editor: Editor,
  pickedColor?: HighlightColor
): boolean {
  if (pickedColor) {
    setLastHighlightColor(pickedColor);
  }
  const color = pickedColor ?? shortcutHighlightColor(editor.state);
  if (sourceContextOf(editor.state)) {
    return runSourceTransform(editor.state, dispatchOf(editor), source =>
      fromSourceEdit(sourceToggleHighlight(source, color))
    );
  }
  return toggleColorMark(editor, HIGHLIGHT_MARK, color);
}

/** Removes the highlight under the selection ("Remove highlight"). */
export function removeHighlightFormat(editor: Editor): boolean {
  if (sourceContextOf(editor.state)) {
    return runSourceTransform(editor.state, dispatchOf(editor), source =>
      fromSourceEdit(sourceRemoveHighlight(source))
    );
  }
  return removeColorMark(editor, HIGHLIGHT_MARK);
}

/**
 * Colors the selection's text in `color` (a text color swatch). Text
 * already in `color` loses it; highlighted text becomes colored text.
 * `color` is remembered for the toolbar button.
 */
export function toggleTextColorFormat(
  editor: Editor,
  color: HighlightColor
): boolean {
  setLastTextColor(color);
  if (sourceContextOf(editor.state)) {
    return runSourceTransform(editor.state, dispatchOf(editor), source =>
      fromSourceEdit(sourceToggleTextColor(source, color))
    );
  }
  return toggleColorMark(editor, TEXT_COLOR_MARK, color);
}

/** Removes the text color under the selection ("Remove text color"). */
export function removeTextColorFormat(editor: Editor): boolean {
  if (sourceContextOf(editor.state)) {
    return runSourceTransform(editor.state, dispatchOf(editor), source =>
      fromSourceEdit(sourceRemoveTextColor(source))
    );
  }
  return removeColorMark(editor, TEXT_COLOR_MARK);
}

/* ------------------------------------------------------------------ */
/* Blocks: headings, lists, quotes                                     */
/* ------------------------------------------------------------------ */

interface TextblockTarget {
  node: ProseMirrorNode;
  position: number;
}

/**
 * The text blocks a block command changes: every non-empty one the
 * selection touches, or the caret's block when they are all empty (Live's
 * `blockTargets`: non-blank lines, else the caret line). Table cells are
 * never targets: a cell cannot become another block.
 */
function blockTargets(state: EditorState): TextblockTarget[] {
  const { from, to, $from } = state.selection;
  const targets: TextblockTarget[] = [];
  state.doc.nodesBetween(from, to, (node, position) => {
    if (node.isTextblock) {
      if (!isTableCellNode(node)) {
        targets.push({ node, position });
      }
      return false;
    }
    return true;
  });
  const filled = targets.filter(target => target.node.content.size > 0);
  if (filled.length > 0) {
    return filled;
  }
  return $from.parent.isTextblock && !isTableCellNode($from.parent)
    ? [{ node: $from.parent, position: $from.before() }]
    : [];
}

/** The innermost list item holding the text block at `position` as its first child. */
function itemOf(
  doc: ProseMirrorNode,
  position: number
): {
  item: ProseMirrorNode;
  list: ProseMirrorNode;
  listPosition: number;
} | null {
  const $inside = doc.resolve(position + 1);
  for (let depth = $inside.depth - 1; depth > 1; depth -= 1) {
    const node = $inside.node(depth);
    if (LIST_ITEMS.has(node.type.name)) {
      return $inside.index(depth) === 0 && depth === $inside.depth - 1
        ? {
            item: node,
            list: $inside.node(depth - 1),
            listPosition: $inside.before(depth - 1)
          }
        : null;
    }
  }
  return null;
}

function isInList(doc: ProseMirrorNode, position: number): boolean {
  const $inside = doc.resolve(position + 1);
  for (let depth = $inside.depth - 1; depth > 0; depth -= 1) {
    if (LIST_ITEMS.has($inside.node(depth).type.name)) {
      return true;
    }
  }
  return false;
}

/**
 * Lifts the text block at `position` out of every list around it (Live
 * replaces a list marker with the heading marker). Returns where the block
 * is afterwards.
 */
function liftOutOfLists(transaction: Transaction, position: number): number {
  let current = position;
  for (
    let guard = 0;
    guard < 32 && isInList(transaction.doc, current);
    guard += 1
  ) {
    const $inside = transaction.doc.resolve(current + 1);
    let itemType = null;
    for (let depth = $inside.depth - 1; depth > 0 && !itemType; depth -= 1) {
      const node = $inside.node(depth);
      if (LIST_ITEMS.has(node.type.name)) {
        itemType = node.type;
      }
    }
    if (!itemType) {
      break;
    }
    const scratch = EditorState.create({
      schema: transaction.doc.type.schema,
      doc: transaction.doc,
      selection: TextSelection.create(transaction.doc, current + 1)
    });
    const lifted: { transaction: Transaction | null } = { transaction: null };
    liftListItem(itemType)(scratch, next => {
      lifted.transaction = next;
    });
    const steps = lifted.transaction;
    if (!steps) {
      break;
    }
    for (const step of steps.steps) {
      transaction.step(step);
    }
    current = steps.mapping.map(current + 1) - 1;
  }
  return current;
}

/**
 * The caret's text block out of every list around it, as the paragraph it
 * holds (one undo step; the block menu's "Turn into → Text" on a list item).
 */
export function liftOutOfListsFormat(editor: Editor): boolean {
  const { state } = editor;
  const { $from } = state.selection;
  if (!$from.parent.isTextblock || $from.depth === 0) {
    return false;
  }
  const transaction = state.tr;
  liftOutOfLists(transaction, $from.before());
  if (!transaction.docChanged) {
    return false;
  }
  editor.view.dispatch(transaction.scrollIntoView());
  return true;
}

/**
 * Heading `level` on the selected blocks (`⌘⌥1–3`, toolbar, `/` menu):
 * replaces a paragraph, another heading level or a list item; when they
 * all are already that heading, they become paragraphs. Quotes stay.
 */
export function toggleHeadingFormat(editor: Editor, level: number): boolean {
  const { state } = editor;
  const dispatch = dispatchOf(editor);
  if (sourceContextOf(state)) {
    return runSourceTransform(state, dispatch, source =>
      fromSourceEdit(sourceToggleHeading(source, level))
    );
  }
  const heading = state.schema.nodes[BLOCK_NODES.heading];
  const paragraph = state.schema.nodes[BLOCK_NODES.paragraph];
  const targets = blockTargets(state);
  if (!heading || !paragraph || targets.length === 0) {
    return false;
  }
  const isAll = targets.every(
    target => target.node.type === heading && target.node.attrs.level === level
  );
  const transaction = state.tr;
  let positions = targets.map(target => target.position);
  for (let index = positions.length - 1; index >= 0; index -= 1) {
    if (isAll) {
      break;
    }
    const before = transaction.steps.length;
    const lifted = liftOutOfLists(transaction, positions[index]);
    if (transaction.steps.length > before) {
      const mapping = transaction.mapping.slice(before);
      positions = positions.map((position, at) =>
        at === index ? lifted : mapping.map(position + 1) - 1
      );
    }
  }
  for (const position of positions) {
    const node = transaction.doc.nodeAt(position);
    if (!node?.isTextblock) {
      continue;
    }
    if (isAll) {
      transaction.setNodeMarkup(position, paragraph, {
        markOrder: node.attrs.markOrder ?? null
      });
    } else if (node.type === heading) {
      transaction.setNodeMarkup(position, heading, { ...node.attrs, level });
    } else {
      transaction.setNodeMarkup(position, heading, {
        level,
        markOrder: node.attrs.markOrder ?? null
      });
    }
  }
  dispatch?.(transaction.scrollIntoView());
  return true;
}

const LIST_NAMES: Record<ListKind, { list: string; item: string }> = {
  bullet: { list: BLOCK_NODES.bulletList, item: BLOCK_NODES.listItem },
  ordered: { list: BLOCK_NODES.orderedList, item: BLOCK_NODES.listItem },
  task: { list: BLOCK_NODES.taskList, item: BLOCK_NODES.taskItem }
};

function kindOfList(list: ProseMirrorNode): ListKind | null {
  switch (list.type.name) {
    case BLOCK_NODES.bulletList:
      return LIST_KINDS.bullet;
    case BLOCK_NODES.orderedList:
      return LIST_KINDS.ordered;
    case BLOCK_NODES.taskList:
      return LIST_KINDS.task;
    default:
      return null;
  }
}

/**
 * Turns the list at `position` into a `kind` list: its type and its own
 * items change, their content and nesting stay; a bullet character
 * survives a bullet ⇄ task change (`+ a` → `+ [ ] a`).
 */
function convertList(
  transaction: Transaction,
  position: number,
  kind: ListKind
): void {
  const list = transaction.doc.nodeAt(position);
  const { schema } = transaction.doc.type;
  const listType = schema.nodes[LIST_NAMES[kind].list];
  const itemType = schema.nodes[LIST_NAMES[kind].item];
  if (!list || !listType || !itemType) {
    return;
  }
  const marker: unknown = list.attrs.marker;
  const attrs: Record<string, unknown> = {
    indent: list.attrs.indent,
    tight: list.attrs.tight
  };
  if (kind !== LIST_KINDS.ordered && typeof marker === 'string') {
    attrs.marker = marker;
  }
  const items: ProseMirrorNode[] = [];
  list.forEach(item => {
    if (item.type === itemType) {
      items.push(item);
      return;
    }
    const itemAttrs: Record<string, unknown> = {
      tight: item.attrs.tight,
      lazy: item.attrs.lazy,
      blankLinesBefore: item.attrs.blankLinesBefore
    };
    if (itemType.name === BLOCK_NODES.taskItem) {
      itemAttrs.checked = false;
    }
    items.push(itemType.create(itemAttrs, item.content, item.marks));
  });
  // One replacement: the list and its items change type together.
  transaction.replaceWith(
    position,
    position + list.nodeSize,
    listType.create(attrs, items, list.marks)
  );
}

/**
 * Bulleted, numbered or task list on the selected blocks (`⌘⇧8/7/9`,
 * toolbar, `/` menu). Blocks already in that kind of list leave it; a list
 * of another kind changes kind (the whole list); headings and paragraphs
 * become list items (joining a list of that kind right above or below).
 */
export function toggleListFormat(editor: Editor, kind: ListKind): boolean {
  const { state } = editor;
  const dispatch = dispatchOf(editor);
  if (sourceContextOf(state)) {
    return runSourceTransform(state, dispatch, source =>
      fromSourceEdit(sourceToggleList(source, kind))
    );
  }
  const targets = blockTargets(state);
  if (targets.length === 0) {
    return false;
  }
  const items = targets.map(target => itemOf(state.doc, target.position));
  const names = LIST_NAMES[kind];
  if (items.every(entry => entry && kindOfList(entry.list) === kind)) {
    return editor.commands.liftListItem(names.item);
  }
  const others = new Map<number, ListKind>();
  for (const entry of items) {
    const listKind = entry ? kindOfList(entry.list) : null;
    if (entry && listKind && listKind !== kind) {
      others.set(entry.listPosition, listKind);
    }
  }
  if (others.size > 0) {
    const transaction = state.tr;
    for (const position of [...others.keys()].sort((a, b) => b - a)) {
      convertList(transaction, position, kind);
    }
    dispatch?.(transaction);
    return true;
  }
  const paragraph = state.schema.nodes[BLOCK_NODES.paragraph];
  return editor
    .chain()
    .command(({ tr }) => {
      for (const target of targets) {
        if (target.node.type.name === BLOCK_NODES.heading && paragraph) {
          tr.setNodeMarkup(target.position, paragraph, {
            markOrder: target.node.attrs.markOrder ?? null
          });
        }
      }
      return true;
    })
    .toggleList(names.list, names.item)
    .run();
}

function isListPart(node: ProseMirrorNode): boolean {
  return LIST_ITEMS.has(node.type.name) || LISTS.has(node.type.name);
}

/**
 * Quote on the selected blocks (`⌘⇧.`, toolbar, `/` menu): wraps them (a
 * list is quoted whole); when they are all quoted, removes one quote level.
 */
export function toggleBlockquoteFormat(editor: Editor): boolean {
  const { state } = editor;
  const dispatch = dispatchOf(editor);
  if (sourceContextOf(state)) {
    return runSourceTransform(state, dispatch, source =>
      fromSourceEdit(sourceToggleBlockquote(source))
    );
  }
  const blockquote = state.schema.nodes[BLOCK_NODES.blockquote];
  const targets = blockTargets(state);
  if (!blockquote || targets.length === 0) {
    return false;
  }
  const isQuoted = (position: number) => {
    const $inside = state.doc.resolve(position + 1);
    for (let depth = $inside.depth; depth > 0; depth -= 1) {
      if ($inside.node(depth).type === blockquote) {
        return true;
      }
    }
    return false;
  };
  const { $from, $to } = state.selection;
  const transaction = state.tr;
  if (targets.every(target => isQuoted(target.position))) {
    const range = $from.blockRange($to, node => node.type === blockquote);
    const target = range ? liftTarget(range) : null;
    if (!range || target === null) {
      return false;
    }
    transaction.lift(range, target);
  } else {
    const range = $from.blockRange($to, node => !isListPart(node));
    const wrapping = range ? findWrapping(range, blockquote) : null;
    if (!range || !wrapping) {
      return false;
    }
    transaction.wrap(range, wrapping);
  }
  dispatch?.(transaction.scrollIntoView());
  return true;
}

/* ------------------------------------------------------------------ */
/* Tasks in source text                                                */
/* ------------------------------------------------------------------ */

/**
 * `⌘Enter` in Markdown kept as source: flips the box of every task line
 * the selection touches (Live's `toggleTasksInSelection`).
 */
export function toggleSourceTasks(editor: Editor): boolean {
  return runSourceTransform(editor.state, dispatchOf(editor), source => {
    const { doc, selection } = source;
    const first = doc.lineAt(selection.main.from).number;
    const last = doc.lineAt(selection.main.to).number;
    const changes = [];
    for (let number = first; number <= last; number += 1) {
      const line = doc.line(number);
      const change = taskToggleChange(line.text, line.from);
      if (change) {
        changes.push(change);
      }
    }
    if (changes.length === 0) {
      return null;
    }
    const set = source.changes(changes);
    return { changes: set, selection: selection.map(set) };
  });
}

/* ------------------------------------------------------------------ */
/* Active formats (toolbar state)                                      */
/* ------------------------------------------------------------------ */

const NO_FORMATS: FormatState = {
  bold: false,
  italic: false,
  strike: false,
  underline: false,
  code: false,
  link: false,
  heading: 0,
  quote: false,
  bullet: false,
  ordered: false,
  task: false,
  highlight: null,
  textColor: null
};

/** Formatting at the selection, for the toolbar's pressed buttons. */
export function activeBlockFormats(state: EditorState): FormatState {
  const source = sourceContextOf(state);
  if (source) {
    return sourceActiveFormats(source.state);
  }
  const { empty, $from } = state.selection;
  const segments = empty ? [] : segmentsOfSelection(state);
  const isActive = (name: string): Mark | null => {
    const type = state.schema.marks[name];
    if (!type) {
      return null;
    }
    if (empty) {
      return type.isInSet(caretMarks(state)) ?? null;
    }
    return marksCovering(state.doc, segments, type)?.[0] ?? null;
  };
  /** The one color `spec` paints over the whole selection, or `null`. */
  const activeColor = (spec: ColorMarkSpec): HighlightColor | null => {
    const type = state.schema.marks[spec.name];
    const covering =
      type && !empty ? marksCovering(state.doc, segments, type) : null;
    const colors = (
      empty
        ? [isActive(spec.name)].filter((mark): mark is Mark => mark !== null)
        : (covering ?? [])
    ).map(spec.colorOf);
    const [first] = colors;
    return first && colors.every(color => color === first) ? first : null;
  };
  const block = $from.parent;
  const item = $from.parent.isTextblock
    ? itemOf(state.doc, $from.before())
    : null;
  let isQuote = false;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const name = $from.node(depth).type.name;
    if (name === BLOCK_NODES.blockquote || name === BLOCK_NODES.callout) {
      isQuote = true;
    }
  }
  const listKind = item ? kindOfList(item.list) : null;
  return {
    ...NO_FORMATS,
    bold: isActive(BLOCK_MARKS.bold) !== null,
    italic: isActive(BLOCK_MARKS.italic) !== null,
    strike: isActive(BLOCK_MARKS.strike) !== null,
    underline: isActive(BLOCK_MARKS.underline) !== null,
    code: isActive(BLOCK_MARKS.code) !== null,
    link: isActive(BLOCK_MARKS.link) !== null,
    heading:
      block.type.name === BLOCK_NODES.heading &&
      typeof block.attrs.level === 'number'
        ? block.attrs.level
        : 0,
    quote: isQuote,
    bullet: listKind === LIST_KINDS.bullet,
    ordered: listKind === LIST_KINDS.ordered,
    task: listKind === LIST_KINDS.task,
    highlight: activeColor(HIGHLIGHT_MARK),
    textColor: activeColor(TEXT_COLOR_MARK)
  };
}
