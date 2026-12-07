import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { ChangeSet, EditorSelection } from '@codemirror/state';
import type {
  ChangeSpec,
  EditorState,
  Line,
  SelectionRange
} from '@codemirror/state';
import type { SyntaxNode, Tree } from '@lezer/common';
import {
  DEFAULT_CALLOUT_COLOR,
  DEFAULT_CALLOUT_ICON,
  serializeCalloutMarker
} from '../model/callout';
import {
  COLOR_SPAN_KINDS,
  DEFAULT_HIGHLIGHT_COLOR,
  HIGHLIGHT_NODES,
  colorSpanStyleOf,
  colorSpanTag,
  highlightMarks,
  highlightTagNode,
  isSameColorSpanStyle
} from './highlight-syntax';
import type {
  ColorSpanKind,
  ColorSpanStyle,
  HighlightColor
} from './highlight-syntax';
import { UNDERLINE_NODES } from './underline-syntax';

/**
 * Pure Markdown formatting transforms: `(state) → changes + selection`.
 * Every action edits the real Markdown source; nothing outside the touched
 * markers/prefixes is rewritten, so the stored text stays byte-identical
 * elsewhere. `formatting-commands.ts` dispatches the result as a single
 * transaction (one undo step) in both raw and live modes.
 */

export interface FormattingEdit {
  changes: ChangeSet;
  selection: EditorSelection;
}

/** Parse budget (ms) before falling back to the partial tree. */
const PARSE_BUDGET_MS = 50;

function treeOf(state: EditorState): Tree {
  return (
    ensureSyntaxTree(state, state.doc.length, PARSE_BUDGET_MS) ??
    syntaxTree(state)
  );
}

function childrenOf(node: SyntaxNode, name: string): SyntaxNode[] {
  const found: SyntaxNode[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === name) {
      found.push(child);
    }
  }
  return found;
}

function ancestorNamed(
  tree: Tree,
  names: ReadonlySet<string>,
  from: number,
  to: number,
  isStrict: boolean
): SyntaxNode | null {
  for (
    let node: SyntaxNode | null = tree.resolveInner(from, 1);
    node;
    node = node.parent
  ) {
    if (!names.has(node.name) || node.from > from || node.to < to) {
      continue;
    }
    if (!isStrict || (node.from < from && node.to > to)) {
      return node;
    }
  }
  return null;
}

function editOf(
  state: EditorState,
  changes: ChangeSpec[],
  selection: (set: ChangeSet) => EditorSelection
): FormattingEdit | null {
  if (changes.length === 0) {
    return null;
  }
  const set = ChangeSet.of(changes, state.doc.length);
  return { changes: set, selection: selection(set) };
}

/* ------------------------------------------------------------------ */
/* Inline toggles                                                      */
/* ------------------------------------------------------------------ */

export const INLINE_FORMATS = {
  bold: 'bold',
  italic: 'italic',
  strike: 'strike',
  underline: 'underline',
  code: 'code'
} as const;

export type InlineFormat = (typeof INLINE_FORMATS)[keyof typeof INLINE_FORMATS];

interface InlineSpec {
  /** Marker written when wrapping. */
  marker: string;
  /** Characters recognised when un-toggling (`*`/`_` for emphasis). */
  chars: ReadonlyArray<string>;
  node: string;
  markName: string;
}

/** Italic writes `*` (works inside words, unlike `_`); both are recognised. */
const INLINE_SPECS: Record<InlineFormat, InlineSpec> = {
  bold: {
    marker: '**',
    chars: ['*', '_'],
    node: 'StrongEmphasis',
    markName: 'EmphasisMark'
  },
  italic: {
    marker: '*',
    chars: ['*', '_'],
    node: 'Emphasis',
    markName: 'EmphasisMark'
  },
  strike: {
    marker: '~~',
    chars: ['~'],
    node: 'Strikethrough',
    markName: 'StrikethroughMark'
  },
  underline: {
    marker: '++',
    chars: ['+'],
    node: UNDERLINE_NODES.underline,
    markName: UNDERLINE_NODES.mark
  },
  code: { marker: '`', chars: ['`'], node: 'InlineCode', markName: 'CodeMark' }
};

interface Span {
  from: number;
  to: number;
}

function countRun(text: string, char: string, isFromEnd: boolean): number {
  let count = 0;
  for (let index = 0; index < text.length; index += 1) {
    const at = isFromEnd ? text.length - 1 - index : index;
    if (text[at] !== char) {
      break;
    }
    count += 1;
  }
  return count;
}

/**
 * Markers immediately around `[from, to]` that the parser did not turn into
 * a node (e.g. an empty `**|**` pair). Runs are counted so `**bold**` never
 * reads as italic and `***x***` reads as both.
 */
function outsideMarkers(
  state: EditorState,
  spec: InlineSpec,
  from: number,
  to: number
): Span[] | null {
  const size = spec.marker.length;
  const before = state.sliceDoc(Math.max(0, from - 3), from);
  const after = state.sliceDoc(to, to + 3);
  for (const char of spec.chars) {
    const run = Math.min(
      countRun(before, char, true),
      countRun(after, char, false)
    );
    const isWrapped =
      spec.node === 'Emphasis'
        ? run % 2 === 1
        : spec.node === 'InlineCode'
          ? run >= 1
          : run >= 2;
    if (isWrapped) {
      return [
        { from: from - size, to: from },
        { from: to, to: to + size }
      ];
    }
  }
  return null;
}

/** Marker spans to delete when `[from, to]` already carries the format. */
function inlineMatch(
  state: EditorState,
  tree: Tree,
  spec: InlineSpec,
  from: number,
  to: number,
  isStrict: boolean
): Span[] | null {
  const node = ancestorNamed(tree, new Set([spec.node]), from, to, isStrict);
  if (node) {
    const marks = childrenOf(node, spec.markName);
    if (marks.length >= 2) {
      const first = marks[0];
      const last = marks[marks.length - 1];
      return [
        { from: first.from, to: first.to },
        { from: last.from, to: last.to }
      ];
    }
  }
  return outsideMarkers(state, spec, from, to);
}

const WORD_CHAR = /[\p{L}\p{N}_]/u;

/** The word around `pos`, or `null` when the caret touches no word. */
export function wordAt(state: EditorState, pos: number): Span | null {
  const line = state.doc.lineAt(pos);
  let from = pos - line.from;
  let to = from;
  while (from > 0 && WORD_CHAR.test(line.text[from - 1])) {
    from -= 1;
  }
  while (to < line.text.length && WORD_CHAR.test(line.text[to])) {
    to += 1;
  }
  return from === to ? null : { from: line.from + from, to: line.from + to };
}

/**
 * Inline segments of `[from, to]`: one per line, after the block prefix
 * (quote, list marker, heading) and trimmed, so wrapping never produces
 * `** text**` (which Markdown would not render).
 */
function lineSegments(state: EditorState, from: number, to: number): Span[] {
  const segments: Span[] = [];
  const first = state.doc.lineAt(from).number;
  const last = state.doc.lineAt(to).number;
  for (let number = first; number <= last; number += 1) {
    const line = state.doc.line(number);
    const anatomy = parseLine(line.text);
    let start = Math.max(from, line.from + anatomy.markerEnd);
    let end = Math.min(to, line.to);
    while (start < end && /\s/.test(state.sliceDoc(start, start + 1))) {
      start += 1;
    }
    while (end > start && /\s/.test(state.sliceDoc(end - 1, end))) {
      end -= 1;
    }
    if (start < end) {
      segments.push({ from: start, to: end });
    }
  }
  return segments;
}

function dedupeSpans(spans: Span[]): ChangeSpec[] {
  const seen = new Set<string>();
  const changes: ChangeSpec[] = [];
  for (const span of spans) {
    const key = `${span.from}:${span.to}`;
    if (!seen.has(key)) {
      seen.add(key);
      changes.push({ from: span.from, to: span.to });
    }
  }
  return changes;
}

function toggleInlineAtCursor(
  state: EditorState,
  tree: Tree,
  spec: InlineSpec,
  range: SelectionRange
) {
  const pos = range.head;
  const removals = inlineMatch(state, tree, spec, pos, pos, true);
  if (removals) {
    const changes = ChangeSet.of(dedupeSpans(removals), state.doc.length);
    return { changes, range: EditorSelection.cursor(changes.mapPos(pos, -1)) };
  }
  const word = wordAt(state, pos);
  const size = spec.marker.length;
  if (word) {
    const changes = ChangeSet.of(
      [
        { from: word.from, insert: spec.marker },
        { from: word.to, insert: spec.marker }
      ],
      state.doc.length
    );
    return { changes, range: EditorSelection.cursor(pos + size) };
  }
  const changes = ChangeSet.of(
    { from: pos, insert: spec.marker + spec.marker },
    state.doc.length
  );
  return { changes, range: EditorSelection.cursor(pos + size) };
}

/**
 * Toggles bold/italic/strike/underline/code on every selection range. A range that
 * already carries the format (markers inside, around, or enclosing it) is
 * unwrapped; otherwise each line segment is wrapped. An empty range wraps
 * the word at the caret, or inserts a marker pair with the caret inside.
 */
export function toggleInlineFormat(
  state: EditorState,
  format: InlineFormat
): FormattingEdit {
  const spec = INLINE_SPECS[format];
  const tree = treeOf(state);
  return state.changeByRange(range => {
    if (range.empty) {
      return toggleInlineAtCursor(state, tree, spec, range);
    }
    const segments = lineSegments(state, range.from, range.to);
    const matches = segments.map(segment =>
      inlineMatch(state, tree, spec, segment.from, segment.to, false)
    );
    const isActive =
      segments.length > 0 && matches.every(match => match !== null);
    const changes: ChangeSpec[] = isActive
      ? dedupeSpans(matches.flatMap(match => match ?? []))
      : segments.flatMap((segment, index) =>
          matches[index]
            ? []
            : [
                { from: segment.from, insert: spec.marker },
                { from: segment.to, insert: spec.marker }
              ]
        );
    const set = ChangeSet.of(changes, state.doc.length);
    // One segment keeps exactly the text selected; several lines keep the
    // whole block (markers included) selected.
    const isSingle = segments.length === 1;
    const from = set.mapPos(range.from, isSingle ? 1 : -1);
    const to = Math.max(from, set.mapPos(range.to, isSingle ? -1 : 1));
    return {
      changes: set,
      range:
        range.anchor <= range.head
          ? EditorSelection.range(from, to)
          : EditorSelection.range(to, from)
    };
  });
}

/** Whether the main selection carries the inline format. */
export function isInlineFormatActive(
  state: EditorState,
  format: InlineFormat
): boolean {
  const spec = INLINE_SPECS[format];
  const tree = treeOf(state);
  const { main } = state.selection;
  if (main.empty) {
    return inlineMatch(state, tree, spec, main.head, main.head, true) !== null;
  }
  const segments = lineSegments(state, main.from, main.to);
  return (
    segments.length > 0 &&
    segments.every(
      segment =>
        inlineMatch(state, tree, spec, segment.from, segment.to, false) !== null
    )
  );
}

/* ------------------------------------------------------------------ */
/* Highlights and text colors                                          */
/* ------------------------------------------------------------------ */

/*
 * A highlight (`==x==`, `=={green}x==`) and a text color (`=={red:text}x==`)
 * share the `==` delimiter: one span holds one style. Applying a style to a
 * span of the other kind rewrites its tag, so text is never both.
 */

const HIGHLIGHT_NODE_SET: ReadonlySet<string> = new Set([
  HIGHLIGHT_NODES.highlight
]);

interface HighlightMatch {
  style: ColorSpanStyle;
  /** Opening `==` plus any color tag. */
  open: Span;
  close: Span;
}

/** The highlight enclosing `[from, to]` (strictly inside for a caret). */
function highlightAt(
  state: EditorState,
  tree: Tree,
  from: number,
  to: number
): HighlightMatch | null {
  const node = ancestorNamed(tree, HIGHLIGHT_NODE_SET, from, to, from === to);
  const marks = node ? highlightMarks(node) : null;
  if (!node || !marks) {
    return null;
  }
  return {
    style: colorSpanStyleOf(node, (a, b) => state.sliceDoc(a, b)),
    open: {
      from: marks.open.from,
      to: highlightTagNode(node)?.to ?? marks.open.to
    },
    close: { from: marks.close.from, to: marks.close.to }
  };
}

/**
 * Change that applies `style` to an existing span: `null` removes it (both
 * markers and the tag), otherwise only the tag is rewritten.
 */
function recolorChanges(
  match: HighlightMatch,
  style: ColorSpanStyle | null
): ChangeSpec[] {
  if (style === null) {
    return [
      { from: match.open.from, to: match.open.to },
      { from: match.close.from, to: match.close.to }
    ];
  }
  return [
    {
      from: match.open.from + 2,
      to: match.open.to,
      insert: colorSpanTag(style)
    }
  ];
}

/** Selection mapped through `set`, keeping its direction. */
function mappedRange(
  set: ChangeSet,
  range: SelectionRange,
  isSingle: boolean
): SelectionRange {
  if (range.empty) {
    return EditorSelection.cursor(set.mapPos(range.head, -1));
  }
  const from = set.mapPos(range.from, isSingle ? 1 : -1);
  const to = Math.max(from, set.mapPos(range.to, isSingle ? -1 : 1));
  return range.anchor <= range.head
    ? EditorSelection.range(from, to)
    : EditorSelection.range(to, from);
}

/**
 * Toggles a `style` span on every selection range. Text already in `style`
 * is unwrapped; in another style, only its tag changes. Otherwise each line
 * segment is wrapped as `==text==`, `=={color}text==` or
 * `=={color:text}text==`. An empty range wraps the word at the caret, or
 * inserts an empty pair with the caret inside.
 */
function toggleColorSpan(
  state: EditorState,
  style: ColorSpanStyle
): FormattingEdit {
  const tree = treeOf(state);
  const opener = `==${colorSpanTag(style)}`;
  return state.changeByRange(range => {
    if (range.empty) {
      const match = highlightAt(state, tree, range.head, range.head);
      if (match) {
        const set = ChangeSet.of(
          recolorChanges(
            match,
            isSameColorSpanStyle(match.style, style) ? null : style
          ),
          state.doc.length
        );
        return { changes: set, range: mappedRange(set, range, true) };
      }
      const word = wordAt(state, range.head);
      const at = word ?? { from: range.head, to: range.head };
      const set = ChangeSet.of(
        [
          { from: at.from, insert: opener },
          { from: at.to, insert: '==' }
        ],
        state.doc.length
      );
      return {
        changes: set,
        range: EditorSelection.cursor(range.head + opener.length)
      };
    }
    const segments = lineSegments(state, range.from, range.to);
    const matches = segments.map(segment =>
      highlightAt(state, tree, segment.from, segment.to)
    );
    const isActive =
      segments.length > 0 && matches.every(match => match !== null);
    const isSameStyle =
      isActive &&
      matches.every(
        match => match !== null && isSameColorSpanStyle(match.style, style)
      );
    const changes: ChangeSpec[] = isActive
      ? dedupeChanges(
          matches.flatMap(match =>
            match ? recolorChanges(match, isSameStyle ? null : style) : []
          )
        )
      : segments.flatMap((segment, index) =>
          matches[index]
            ? recolorChanges(matches[index], style)
            : [
                { from: segment.from, insert: opener },
                { from: segment.to, insert: '==' }
              ]
        );
    const set = ChangeSet.of(dedupeChanges(changes), state.doc.length);
    return {
      changes: set,
      range: mappedRange(set, range, segments.length === 1)
    };
  });
}

/**
 * Toggles a `color` highlight on every selection range (see
 * `toggleColorSpan`); colored text becomes highlighted text.
 */
export function toggleHighlight(
  state: EditorState,
  color: HighlightColor = DEFAULT_HIGHLIGHT_COLOR
): FormattingEdit {
  return toggleColorSpan(state, { kind: COLOR_SPAN_KINDS.highlight, color });
}

/**
 * Toggles a `color` text color on every selection range (see
 * `toggleColorSpan`); highlighted text becomes colored text.
 */
export function toggleTextColor(
  state: EditorState,
  color: HighlightColor
): FormattingEdit {
  return toggleColorSpan(state, { kind: COLOR_SPAN_KINDS.text, color });
}

/** Removes the `kind` spans around every selection range (if any). */
function removeColorSpan(
  state: EditorState,
  kind: ColorSpanKind
): FormattingEdit | null {
  const tree = treeOf(state);
  let hasChange = false;
  const edit = state.changeByRange(range => {
    const segments = range.empty
      ? [{ from: range.head, to: range.head }]
      : lineSegments(state, range.from, range.to);
    const changes = dedupeChanges(
      segments.flatMap(segment => {
        const match = highlightAt(state, tree, segment.from, segment.to);
        return match?.style.kind === kind ? recolorChanges(match, null) : [];
      })
    );
    hasChange ||= changes.length > 0;
    const set = ChangeSet.of(changes, state.doc.length);
    return {
      changes: set,
      range: mappedRange(set, range, segments.length === 1)
    };
  });
  return hasChange ? edit : null;
}

/** Removes the highlight around every selection range (if any). */
export function removeHighlight(state: EditorState): FormattingEdit | null {
  return removeColorSpan(state, COLOR_SPAN_KINDS.highlight);
}

/** Removes the text color around every selection range (if any). */
export function removeTextColor(state: EditorState): FormattingEdit | null {
  return removeColorSpan(state, COLOR_SPAN_KINDS.text);
}

/** Color of the `kind` spans covering the main selection, or `null`. */
function activeSpanColor(
  state: EditorState,
  kind: ColorSpanKind
): HighlightColor | null {
  const { main } = state.selection;
  const tree = treeOf(state);
  const colorAt = (from: number, to: number) => {
    const match = highlightAt(state, tree, from, to);
    return match?.style.kind === kind ? match.style.color : null;
  };
  if (main.empty) {
    return colorAt(main.head, main.head);
  }
  const colors = lineSegments(state, main.from, main.to).map(segment =>
    colorAt(segment.from, segment.to)
  );
  const [first] = colors;
  return first && colors.every(color => color === first) ? first : null;
}

/** Color of the highlight at the main selection, or `null`. */
export function activeHighlightColor(
  state: EditorState
): HighlightColor | null {
  return activeSpanColor(state, COLOR_SPAN_KINDS.highlight);
}

/** Text color at the main selection, or `null`. */
export function activeTextColor(state: EditorState): HighlightColor | null {
  return activeSpanColor(state, COLOR_SPAN_KINDS.text);
}

/** Drops repeated changes (two segments inside the same highlight). */
function dedupeChanges(changes: ChangeSpec[]): ChangeSpec[] {
  const seen = new Set<string>();
  return changes.filter(change => {
    const key = JSON.stringify(change);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

/* ------------------------------------------------------------------ */
/* Line anatomy                                                        */
/* ------------------------------------------------------------------ */

export const LIST_KINDS = {
  bullet: 'bullet',
  ordered: 'ordered',
  task: 'task'
} as const;

export type ListKind = (typeof LIST_KINDS)[keyof typeof LIST_KINDS];

export interface ListMarker {
  kind: ListKind;
  /** `-`, `+` or `*` (bullets and tasks). */
  bullet: string;
  number: number;
  /** `.` or `)` (ordered). */
  delimiter: string;
  /** Characters from the marker to the item content, without a task box. */
  contentOffset: number;
}

/** Offsets (within the line) of a line's Markdown block prefix. */
export interface LineAnatomy {
  /** Start of `>` markers (= width of the leading indentation). */
  quoteStart: number;
  quoteEnd: number;
  /** Start of the list/heading marker (after quote and inner indentation). */
  prefixEnd: number;
  /** End of the list/heading marker: where the content starts. */
  markerEnd: number;
  /** Columns of indentation before the marker (nesting depth). */
  indentWidth: number;
  list: ListMarker | null;
  heading: number;
  /** No content and no list/heading marker (quote markers allowed). */
  isBlank: boolean;
}

const CONTAINER_PATTERN = /^([ \t]*)((?:>[ \t]?)*)([ \t]*)/;
const RULE_PATTERN = /^([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const TASK_PATTERN = /^([-+*])([ \t]+)\[[ xX]\](?:[ \t]+|$)/;
const BULLET_PATTERN = /^([-+*])(?:[ \t]+|$)/;
const ORDERED_PATTERN = /^(\d{1,9})([.)])(?:[ \t]+|$)/;
const HEADING_PATTERN = /^(#{1,6})(?:[ \t]+|$)/;

/** Splits a line into its container prefix, block marker and content. */
export function parseLine(text: string): LineAnatomy {
  const container = CONTAINER_PATTERN.exec(text);
  const indent = container?.[1] ?? '';
  const quote = container?.[2] ?? '';
  const inner = container?.[3] ?? '';
  const quoteStart = indent.length;
  const quoteEnd = quoteStart + quote.length;
  const prefixEnd = quoteEnd + inner.length;
  const rest = text.slice(prefixEnd);
  const base = {
    quoteStart,
    quoteEnd,
    prefixEnd,
    indentWidth: indent.length + inner.length
  };
  let list: ListMarker | null = null;
  let markerLength = 0;
  let heading = 0;
  const task = RULE_PATTERN.test(rest) ? null : TASK_PATTERN.exec(rest);
  const bullet =
    task || RULE_PATTERN.test(rest) ? null : BULLET_PATTERN.exec(rest);
  const ordered = ORDERED_PATTERN.exec(rest);
  const headingMatch = HEADING_PATTERN.exec(rest);
  if (task) {
    markerLength = task[0].length;
    list = {
      kind: LIST_KINDS.task,
      bullet: task[1],
      number: 0,
      delimiter: '',
      contentOffset: 1 + task[2].length
    };
  } else if (bullet) {
    markerLength = bullet[0].length;
    list = {
      kind: LIST_KINDS.bullet,
      bullet: bullet[1],
      number: 0,
      delimiter: '',
      contentOffset: Math.max(2, markerLength)
    };
  } else if (ordered) {
    markerLength = ordered[0].length;
    list = {
      kind: LIST_KINDS.ordered,
      bullet: '',
      number: Number(ordered[1]),
      delimiter: ordered[2],
      contentOffset: Math.max(ordered[1].length + 2, markerLength)
    };
  } else if (headingMatch) {
    markerLength = headingMatch[0].length;
    heading = headingMatch[1].length;
  }
  return {
    ...base,
    markerEnd: prefixEnd + markerLength,
    list,
    heading,
    isBlank: markerLength === 0 && rest.trim() === ''
  };
}

interface AnatomyLine {
  line: Line;
  anatomy: LineAnatomy;
}

/** Lines touched by the selection (a range ending at column 0 skips that line). */
function selectedLines(state: EditorState): AnatomyLine[] {
  const numbers = new Set<number>();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from);
    let last = state.doc.lineAt(range.to);
    if (!range.empty && range.to === last.from && last.number > first.number) {
      last = state.doc.line(last.number - 1);
    }
    for (let number = first.number; number <= last.number; number += 1) {
      numbers.add(number);
    }
  }
  return [...numbers]
    .sort((a, b) => a - b)
    .map(number => {
      const line = state.doc.line(number);
      return { line, anatomy: parseLine(line.text) };
    });
}

/** Non-blank selected lines, or every selected line when all are blank. */
function blockTargets(state: EditorState): AnatomyLine[] {
  const lines = selectedLines(state);
  const content = lines.filter(entry => !entry.anatomy.isBlank);
  return content.length > 0 ? content : lines;
}

function replaceMarker(entry: AnatomyLine, marker: string): ChangeSpec[] {
  const { line, anatomy } = entry;
  const current = line.text.slice(anatomy.prefixEnd, anatomy.markerEnd);
  if (current === marker) {
    return [];
  }
  return [
    {
      from: line.from + anatomy.prefixEnd,
      to: line.from + anatomy.markerEnd,
      insert: marker
    }
  ];
}

/**
 * Maps the selection over prefix edits: a caret lands after a newly inserted
 * marker, and a non-empty range grows to include markers at its edges (so a
 * whole-line selection stays whole).
 */
function mappedSelection(state: EditorState) {
  return (set: ChangeSet) =>
    EditorSelection.create(
      state.selection.ranges.map(range => {
        if (range.empty) {
          return EditorSelection.cursor(set.mapPos(range.head, 1));
        }
        const isForward = range.anchor <= range.head;
        return EditorSelection.range(
          set.mapPos(range.anchor, isForward ? -1 : 1),
          set.mapPos(range.head, isForward ? 1 : -1)
        );
      }),
      state.selection.mainIndex
    );
}

/* ------------------------------------------------------------------ */
/* Block toggles                                                       */
/* ------------------------------------------------------------------ */

/**
 * Sets heading `level` on every selected line (replacing another level or a
 * list marker); when all lines already have that level, removes it.
 */
export function toggleHeading(
  state: EditorState,
  level: number
): FormattingEdit | null {
  const lines = blockTargets(state);
  const isSame = lines.every(entry => entry.anatomy.heading === level);
  const marker = isSame ? '' : `${'#'.repeat(level)} `;
  return editOf(
    state,
    lines.flatMap(entry => replaceMarker(entry, marker)),
    mappedSelection(state)
  );
}

function previousOrderedNumber(
  state: EditorState,
  lineNumber: number,
  width: number
): number {
  for (let number = lineNumber - 1; number >= 1; number -= 1) {
    const anatomy = parseLine(state.doc.line(number).text);
    if (anatomy.isBlank || anatomy.indentWidth < width) {
      return 0;
    }
    if (anatomy.indentWidth > width) {
      continue;
    }
    return anatomy.list?.kind === LIST_KINDS.ordered ? anatomy.list.number : 0;
  }
  return 0;
}

/** Renumbers the ordered items that continue the list after `lineNumber`. */
function renumberFollowing(
  state: EditorState,
  lineNumber: number,
  width: number,
  nextNumber: number
): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  let expected = nextNumber;
  for (let number = lineNumber + 1; number <= state.doc.lines; number += 1) {
    const line = state.doc.line(number);
    const anatomy = parseLine(line.text);
    if (anatomy.isBlank || !anatomy.list || anatomy.indentWidth < width) {
      break;
    }
    if (anatomy.indentWidth > width) {
      continue;
    }
    if (anatomy.list.kind !== LIST_KINDS.ordered) {
      break;
    }
    const digits = String(anatomy.list.number);
    if (anatomy.list.number !== expected) {
      changes.push({
        from: line.from + anatomy.prefixEnd,
        to: line.from + anatomy.prefixEnd + digits.length,
        insert: String(expected)
      });
    }
    expected += 1;
  }
  return changes;
}

/**
 * Turns the selected lines into a bullet, ordered or task list (converting
 * between list types and from headings); when all lines already are that
 * list type, removes the markers. Ordered items are numbered per nesting
 * level, continuing a list right above, and the items after are renumbered.
 */
export function toggleList(
  state: EditorState,
  kind: ListKind
): FormattingEdit | null {
  const lines = blockTargets(state);
  const isSame = lines.every(entry => entry.anatomy.list?.kind === kind);
  if (isSame) {
    return editOf(
      state,
      lines.flatMap(entry => replaceMarker(entry, '')),
      mappedSelection(state)
    );
  }
  const counters = new Map<number, number>();
  const changes: ChangeSpec[] = [];
  let lastWidth = 0;
  let lastNumber = 0;
  for (const entry of lines) {
    const { anatomy } = entry;
    const width = anatomy.indentWidth;
    for (const key of [...counters.keys()]) {
      if (key > width) {
        counters.delete(key);
      }
    }
    const bulletChar =
      anatomy.list && anatomy.list.kind !== LIST_KINDS.ordered
        ? anatomy.list.bullet
        : '-';
    let marker: string;
    if (kind === LIST_KINDS.ordered) {
      const number =
        counters.get(width) ??
        previousOrderedNumber(state, entry.line.number, width) + 1;
      counters.set(width, number + 1);
      const delimiter =
        anatomy.list?.kind === LIST_KINDS.ordered
          ? anatomy.list.delimiter
          : '.';
      marker = `${number}${delimiter} `;
      lastWidth = width;
      lastNumber = number;
    } else if (kind === LIST_KINDS.task) {
      marker =
        anatomy.list?.kind === LIST_KINDS.task
          ? entry.line.text.slice(anatomy.prefixEnd, anatomy.markerEnd)
          : `${bulletChar} [ ] `;
    } else {
      marker = `${bulletChar} `;
    }
    changes.push(...replaceMarker(entry, marker));
  }
  const lastLine = lines[lines.length - 1];
  if (kind === LIST_KINDS.ordered && lastLine) {
    changes.push(
      ...renumberFollowing(
        state,
        lastLine.line.number,
        lastWidth,
        lastNumber + 1
      )
    );
  }
  return editOf(state, changes, mappedSelection(state));
}

/** Adds `> ` to the selected lines, or removes one quote level from all. */
export function toggleBlockquote(state: EditorState): FormattingEdit | null {
  const lines = selectedLines(state);
  const content = lines.filter(entry => entry.line.text.trim() !== '');
  const isQuoted =
    content.length > 0 &&
    content.every(entry => entry.anatomy.quoteEnd > entry.anatomy.quoteStart);
  const changes: ChangeSpec[] = [];
  for (const { line, anatomy } of lines) {
    const hasQuote = anatomy.quoteEnd > anatomy.quoteStart;
    if (isQuoted) {
      if (hasQuote) {
        const at = line.from + anatomy.quoteStart;
        const hasSpace = line.text[anatomy.quoteStart + 1] === ' ';
        changes.push({ from: at, to: at + (hasSpace ? 2 : 1) });
      }
      continue;
    }
    if (hasQuote && line.text.trim() !== '') {
      continue;
    }
    // A blank line inside a multi-line quote keeps the quote in one piece.
    const isBlankInside = line.text.trim() === '' && lines.length > 1;
    if (isBlankInside && hasQuote) {
      continue;
    }
    changes.push({
      from: line.from + anatomy.quoteStart,
      insert: isBlankInside ? '>' : '> '
    });
  }
  return editOf(state, changes, mappedSelection(state));
}

const FENCE = '```';

/**
 * Wraps the lines of the main selection in a fenced code block, or removes
 * the fences of the block that contains the selection.
 */
export function toggleCodeBlock(state: EditorState): FormattingEdit | null {
  const { main } = state.selection;
  const tree = treeOf(state);
  const fenced = ancestorNamed(
    tree,
    new Set(['FencedCode']),
    main.from,
    main.to,
    false
  );
  if (fenced) {
    const open = state.doc.lineAt(fenced.from);
    const marks = childrenOf(fenced, 'CodeMark');
    const closeMark = marks.length > 1 ? marks[marks.length - 1] : null;
    const close =
      closeMark && state.doc.lineAt(closeMark.from).number > open.number
        ? state.doc.lineAt(closeMark.from)
        : null;
    const changes: ChangeSpec[] = [];
    if (close && close.number === open.number + 1) {
      changes.push({ from: open.from, to: close.to });
    } else {
      changes.push({
        from: open.from,
        to: Math.min(open.to + 1, state.doc.length)
      });
      if (close) {
        changes.push({ from: close.from - 1, to: close.to });
      }
    }
    return editOf(state, changes, mappedSelection(state));
  }
  const first = state.doc.lineAt(main.from);
  let last = state.doc.lineAt(main.to);
  if (!main.empty && main.to === last.from && last.number > first.number) {
    last = state.doc.line(last.number - 1);
  }
  const indent = /^[ \t]*/.exec(first.text)?.[0] ?? '';
  if (first.number === last.number && first.text.trim() === '') {
    const insert = `${indent}${FENCE}\n${indent}\n${indent}${FENCE}`;
    return editOf(state, [{ from: first.from, to: first.to, insert }], () =>
      EditorSelection.single(first.from + indent.length * 2 + 4)
    );
  }
  const closeAt = last.to;
  return editOf(
    state,
    [
      { from: first.from, insert: `${indent}${FENCE}\n` },
      { from: closeAt, insert: `\n${indent}${FENCE}` }
    ],
    set =>
      EditorSelection.create(
        state.selection.ranges.map(range => {
          const map = (pos: number) =>
            set.mapPos(pos, pos === closeAt ? -1 : 1);
          return EditorSelection.range(map(range.anchor), map(range.head));
        }),
        state.selection.mainIndex
      )
  );
}

/* ------------------------------------------------------------------ */
/* List indentation                                                    */
/* ------------------------------------------------------------------ */

function nestedNumber(
  state: EditorState,
  lineNumber: number,
  width: number
): number {
  return previousOrderedNumber(state, lineNumber, width) + 1;
}

/**
 * Tab / Shift+Tab on list items: nests an item under the previous one (by
 * that item's content offset) or moves it back to its parent's level.
 * Ordered items are renumbered for their new level. Returns `null` when a
 * selected line is not a list item (the caller falls back to plain indent).
 */
export function indentListItems(
  state: EditorState,
  direction: 1 | -1
): FormattingEdit | null {
  const lines = selectedLines(state);
  if (lines.length === 0 || lines.some(entry => !entry.anatomy.list)) {
    return null;
  }
  const changes: ChangeSpec[] = [];
  let previous: { width: number; number: number; isOrdered: boolean } | null =
    null;
  for (const { line, anatomy } of lines) {
    const list = anatomy.list;
    if (!list) {
      continue;
    }
    const at = line.from + anatomy.prefixEnd;
    let newWidth = anatomy.indentWidth;
    if (direction > 0) {
      const above =
        line.number > 1
          ? parseLine(state.doc.line(line.number - 1).text)
          : null;
      const unit =
        above?.list && above.indentWidth === anatomy.indentWidth
          ? above.list.contentOffset
          : list.contentOffset;
      changes.push({ from: at, insert: ' '.repeat(unit) });
      newWidth += unit;
    } else {
      let parentWidth = 0;
      for (let number = line.number - 1; number >= 1; number -= 1) {
        const candidate = parseLine(state.doc.line(number).text);
        if (candidate.list && candidate.indentWidth < anatomy.indentWidth) {
          parentWidth = candidate.indentWidth;
          break;
        }
      }
      const whitespace = /[ \t]*$/.exec(line.text.slice(0, anatomy.prefixEnd));
      const removable = Math.min(
        anatomy.indentWidth - parentWidth,
        whitespace?.[0].length ?? 0
      );
      if (removable > 0) {
        changes.push({ from: at - removable, to: at });
        newWidth -= removable;
      }
    }
    if (list.kind === LIST_KINDS.ordered && newWidth !== anatomy.indentWidth) {
      const number: number =
        previous && previous.width === newWidth && previous.isOrdered
          ? previous.number + 1
          : nestedNumber(state, line.number, newWidth);
      const digits = String(list.number);
      if (number !== list.number) {
        changes.push({
          from: at,
          to: at + digits.length,
          insert: String(number)
        });
      }
      previous = { width: newWidth, number, isOrdered: true };
    } else {
      previous = {
        width: newWidth,
        number: list.number,
        isOrdered: list.kind === LIST_KINDS.ordered
      };
    }
  }
  if (changes.length === 0) {
    // Nothing to move (already top level): still consume the key.
    return {
      changes: ChangeSet.empty(state.doc.length),
      selection: state.selection
    };
  }
  return editOf(state, changes, mappedSelection(state));
}

/**
 * Enter on an empty list item (marker only, caret at its end) ends the list:
 * a nested item moves up one level, a top-level item loses its marker.
 * Returns `null` otherwise so the regular list continuation runs.
 */
export function exitEmptyListItem(state: EditorState): FormattingEdit | null {
  const { main } = state.selection;
  if (!main.empty || state.selection.ranges.length > 1) {
    return null;
  }
  const line = state.doc.lineAt(main.head);
  const anatomy = parseLine(line.text);
  const isEmptyItem =
    anatomy.list !== null &&
    line.text.slice(anatomy.markerEnd).trim() === '' &&
    main.head >= line.from + anatomy.markerEnd;
  if (!isEmptyItem) {
    return null;
  }
  if (anatomy.indentWidth > 0) {
    return indentListItems(state, -1);
  }
  return editOf(
    state,
    [{ from: line.from + anatomy.prefixEnd, to: line.to }],
    set => EditorSelection.single(set.mapPos(main.head, -1))
  );
}

/* ------------------------------------------------------------------ */
/* Insertions                                                          */
/* ------------------------------------------------------------------ */

/**
 * Inserts `block` as its own paragraph at the main caret: it replaces an
 * empty line, otherwise goes after the current line. Blank lines keep it
 * apart from neighbouring text (`---` right under text would be a heading).
 * `select` is a span inside `block` to select; by default the caret goes to
 * the line after the block.
 */
function insertBlock(
  state: EditorState,
  block: string,
  select?: Span
): FormattingEdit {
  const line = state.doc.lineAt(state.selection.main.head);
  const isEmptyLine = line.text.trim() === '';
  const from = isEmptyLine ? line.from : line.to;
  const previousBlank =
    line.number === 1 || state.doc.line(line.number - 1).text.trim() === '';
  const prefix = isEmptyLine ? (previousBlank ? '' : '\n') : '\n\n';
  const hasNext = line.number < state.doc.lines;
  const nextBlank =
    hasNext && state.doc.line(line.number + 1).text.trim() === '';
  const suffix = nextBlank ? '' : '\n';
  const insert = `${prefix}${block}${suffix}`;
  const changes = ChangeSet.of(
    { from, to: isEmptyLine ? line.to : from, insert },
    state.doc.length
  );
  const start = from + prefix.length;
  const selection = select
    ? EditorSelection.single(start + select.from, start + select.to)
    : EditorSelection.single(start + block.length + 1);
  return { changes, selection };
}

export function insertHorizontalRule(state: EditorState): FormattingEdit {
  return insertBlock(state, '---');
}

/** A `[TOC]` line, rendered as a table of contents in live preview. */
export function insertTableOfContents(state: EditorState): FormattingEdit {
  return insertBlock(state, '[TOC]');
}

/**
 * A callout with the default color and icon; its body placeholder is
 * selected so typing replaces it.
 */
export function insertCallout(
  state: EditorState,
  placeholder: string
): FormattingEdit {
  const marker = `> ${serializeCalloutMarker({
    color: DEFAULT_CALLOUT_COLOR,
    icon: DEFAULT_CALLOUT_ICON
  })}`;
  const bodyStart = marker.length + '\n> '.length;
  return insertBlock(state, `${marker}\n> ${placeholder}`, {
    from: bodyStart,
    to: bodyStart + placeholder.length
  });
}

/**
 * A 3-column table with a header row and two empty body rows; the first
 * header cell is selected so typing replaces it.
 */
export function insertTable(
  state: EditorState,
  headerLabel: (column: number) => string
): FormattingEdit {
  const headers = [1, 2, 3].map(headerLabel);
  const header = `| ${headers.join(' | ')} |`;
  const delimiter = `| ${headers.map(() => '---').join(' | ')} |`;
  const row = `| ${headers.map(() => ' ').join(' | ')} |`;
  const block = [header, delimiter, row, row].join('\n');
  return insertBlock(state, block, { from: 2, to: 2 + headers[0].length });
}

const URL_PATTERN = /^(?:[a-z][a-z0-9+.-]*:\/\/|mailto:|www\.)\S+$/i;
const LINK_NODES = new Set(['Link']);

/**
 * Cmd/Ctrl+K: wraps the selection as `[text](url)` with the `url` placeholder
 * selected; a selected URL becomes `[](url)` with the caret in the text. In
 * an existing link, selects its URL. An empty caret links the word under it.
 */
export function insertLink(
  state: EditorState,
  urlPlaceholder: string
): FormattingEdit {
  const tree = treeOf(state);
  return state.changeByRange(range => {
    const existing = ancestorNamed(
      tree,
      LINK_NODES,
      range.from,
      range.to,
      false
    );
    const url = existing ? childrenOf(existing, 'URL')[0] : undefined;
    if (url) {
      return { range: EditorSelection.range(url.from, url.to) };
    }
    const target = range.empty ? wordAt(state, range.head) : range;
    if (!target) {
      return {
        changes: { from: range.head, insert: '[]()' },
        range: EditorSelection.cursor(range.head + 1)
      };
    }
    const text = state.sliceDoc(target.from, target.to);
    if (URL_PATTERN.test(text.trim())) {
      return {
        changes: { from: target.from, to: target.to, insert: `[](${text})` },
        range: EditorSelection.cursor(target.from + 1)
      };
    }
    const insert = `[${text}](${urlPlaceholder})`;
    const urlFrom = target.from + text.length + 3;
    return {
      changes: { from: target.from, to: target.to, insert },
      range: EditorSelection.range(urlFrom, urlFrom + urlPlaceholder.length)
    };
  });
}

/**
 * `[[`: wraps a selection as `[[text]]`, or inserts `[[]]` with the caret
 * inside (the caller then opens the title autocomplete).
 */
export function insertWikilink(state: EditorState): FormattingEdit {
  return state.changeByRange(range => {
    if (range.empty) {
      return {
        changes: { from: range.head, insert: '[[]]' },
        range: EditorSelection.cursor(range.head + 2)
      };
    }
    const text = state.sliceDoc(range.from, range.to);
    return {
      changes: { from: range.from, to: range.to, insert: `[[${text}]]` },
      range: EditorSelection.cursor(range.from + text.length + 4)
    };
  });
}

/* ------------------------------------------------------------------ */
/* Active formats (toolbar state)                                      */
/* ------------------------------------------------------------------ */

export interface FormatState {
  bold: boolean;
  italic: boolean;
  strike: boolean;
  underline: boolean;
  code: boolean;
  link: boolean;
  /** Heading level of the line at the selection start (0: none). */
  heading: number;
  quote: boolean;
  bullet: boolean;
  ordered: boolean;
  task: boolean;
  /** Color of the highlight at the selection (`null`: not highlighted). */
  highlight: HighlightColor | null;
  /** Text color at the selection (`null`: not colored). */
  textColor: HighlightColor | null;
}

/** Formatting that applies at the main selection. */
export function activeFormats(state: EditorState): FormatState {
  const { main } = state.selection;
  const anatomy = parseLine(state.doc.lineAt(main.from).text);
  const tree = treeOf(state);
  return {
    bold: isInlineFormatActive(state, INLINE_FORMATS.bold),
    italic: isInlineFormatActive(state, INLINE_FORMATS.italic),
    strike: isInlineFormatActive(state, INLINE_FORMATS.strike),
    underline: isInlineFormatActive(state, INLINE_FORMATS.underline),
    code: isInlineFormatActive(state, INLINE_FORMATS.code),
    link: ancestorNamed(tree, LINK_NODES, main.from, main.to, false) !== null,
    heading: anatomy.heading,
    quote: anatomy.quoteEnd > anatomy.quoteStart,
    bullet: anatomy.list?.kind === LIST_KINDS.bullet,
    ordered: anatomy.list?.kind === LIST_KINDS.ordered,
    task: anatomy.list?.kind === LIST_KINDS.task,
    highlight: activeHighlightColor(state),
    textColor: activeTextColor(state)
  };
}

const CODE_NODES = new Set(['FencedCode', 'CodeBlock', 'InlineCode']);

/** Whether `pos` is inside code (no formatting menus there). */
export function isInsideCode(state: EditorState, pos: number): boolean {
  return ancestorNamed(treeOf(state), CODE_NODES, pos, pos, false) !== null;
}
