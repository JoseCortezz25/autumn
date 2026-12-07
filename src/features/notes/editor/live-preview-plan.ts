import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { EditorState, Line } from '@codemirror/state';
import type { SyntaxNode, Tree } from '@lezer/common';
import { extractLinks } from '../model/wikilink';
import { LINK_STATES } from '../model/link-resolution';
import type { LinkResolution } from '../model/link-resolution';
import { parseImageAlt } from './image-size';
import { codeInfoWord } from './code-languages';
import {
  GFM_DELIMITER_ROW,
  parseAlignment,
  splitTableRow
} from '../model/markdown-table';
import type { TableAlignment } from '../model/markdown-table';
import { parseCalloutMarker } from '../model/callout';
import type { CalloutMarker } from '../model/callout';
import { findDatabaseBlocks, parseDatabaseFence } from '@/features/databases';
import { parseMeetingMarkerLine } from '@/features/meetings';
import {
  COLOR_SPAN_KINDS,
  HIGHLIGHT_NODES,
  colorSpanStyleOf,
  highlightMarks,
  highlightTagNode
} from './highlight-syntax';
import type { ColorSpanStyle, HighlightColor } from './highlight-syntax';
import { UNDERLINE_NODES } from './underline-syntax';

/**
 * Pure description of how the live preview renders a document: which Markdown
 * syntax ranges are hidden, which ranges/lines get styles, and where widgets
 * (images, checkboxes, tables…) replace source text. It never changes the
 * document; `live-preview-extension.ts` turns the plan into decorations.
 *
 * Reveal rules: inline syntax is shown raw on every line touched by the
 * selection; block widgets (images, tables, code fences) are shown raw while
 * the selection touches their lines; list bullets and task checkboxes only
 * while the selection touches the marker itself; wiki-links (`[[Title]]`)
 * while the selection touches the link itself. Nothing is revealed while the
 * editor is unfocused, except around the active find match, which reveals like
 * a caret even while the find field has focus (and also shows a table it falls
 * in as source).
 */

export const LIVE_PREVIEW_CLASSES = {
  syntax: 'cm-lp-syntax',
  heading: 'cm-lp-heading',
  emphasis: 'cm-lp-em',
  strong: 'cm-lp-strong',
  strike: 'cm-lp-strike',
  underline: 'cm-lp-underline',
  inlineCode: 'cm-lp-inline-code',
  link: 'cm-lp-link',
  url: 'cm-lp-url',
  quote: 'cm-lp-quote',
  codeBlock: 'cm-lp-codeblock',
  codeBlockFirst: 'cm-lp-codeblock-first',
  codeBlockLast: 'cm-lp-codeblock-last',
  fenceHidden: 'cm-lp-fence-hidden',
  orderedMark: 'cm-lp-ordered-mark',
  listLine: 'cm-lp-list-line',
  listIndent: 'cm-lp-list-indent',
  bulletSource: 'cm-lp-bullet-source',
  taskSource: 'cm-lp-task-source',
  headingMark: 'cm-lp-heading-mark',
  codeLang: 'cm-lp-code-lang',
  taskDone: 'cm-lp-task-done',
  ruleLine: 'cm-lp-rule-line',
  tableSource: 'cm-lp-table-source',
  tocSource: 'cm-lp-toc-source',
  highlight: 'cm-lp-highlight',
  textColor: 'cm-lp-text-color',
  callout: 'cm-lp-callout',
  calloutFirst: 'cm-lp-callout--first',
  calloutLast: 'cm-lp-callout--last',
  calloutBody: 'cm-lp-callout--body',
  calloutHeader: 'cm-lp-callout--header',
  calloutSolo: 'cm-lp-callout--solo',
  calloutBlank: 'cm-lp-callout--blank',
  wikilink: 'cm-wikilink'
} as const;

/** Class of a revealed (or raw-mode) wiki-link target for its resolution state. */
export function wikilinkClassName(state: LinkResolution['state']): string {
  return `${LIVE_PREVIEW_CLASSES.wikilink} ${LIVE_PREVIEW_CLASSES.wikilink}--${state}`;
}

/** Class of highlighted text: `cm-lp-highlight cm-lp-highlight--green`. */
export function highlightClassName(color: HighlightColor): string {
  return `${LIVE_PREVIEW_CLASSES.highlight} ${LIVE_PREVIEW_CLASSES.highlight}--${color}`;
}

/** Class of colored text: `cm-lp-text-color cm-lp-text-color--red`. */
export function textColorClassName(color: HighlightColor): string {
  return `${LIVE_PREVIEW_CLASSES.textColor} ${LIVE_PREVIEW_CLASSES.textColor}--${color}`;
}

/**
 * Class of a `==` span's content for its style, or `null` when nothing is
 * painted (a text color tag that names no palette color).
 */
export function colorSpanClassName(style: ColorSpanStyle): string | null {
  if (style.kind === COLOR_SPAN_KINDS.highlight) {
    return highlightClassName(style.color);
  }
  return style.color === null ? null : textColorClassName(style.color);
}

/**
 * Content of a `Highlight` node: the span between the opening marks (`==`
 * plus any color or text color tag) and the closing `==`, with its style.
 * The marks stay outside the colored background.
 */
export function highlightContent(
  node: SyntaxNode,
  slice: (from: number, to: number) => string
): { from: number; to: number; style: ColorSpanStyle } | null {
  const marks = highlightMarks(node);
  if (!marks) {
    return null;
  }
  const from = highlightTagNode(node)?.to ?? marks.open.to;
  return { from, to: marks.close.from, style: colorSpanStyleOf(node, slice) };
}

/** Resolves a link target; injected so the plan stays pure. */
export type LinkResolver = (target: string) => LinkResolution;

const UNRESOLVED_LINKS: LinkResolver = () => ({
  state: LINK_STATES.unresolved,
  noteId: null,
  matchCount: 0
});

export type { TableAlignment };

export interface TableData {
  header: string[];
  rows: string[][];
  alignments: TableAlignment[];
}

/** One rendered line of a `[TOC]` block. */
export interface TocEntry {
  /** Heading level (1–6). */
  level: number;
  /** Nesting depth inside the TOC (0 = outermost). */
  depth: number;
  /** Outline number: `1.`, `2.`, `2.1`, `2.1.3`… */
  number: string;
  /** Heading text without Markdown syntax. */
  text: string;
}

/** An ATX heading as listed by the table of contents. */
export interface TocHeading {
  level: number;
  text: string;
  /** Start of the heading line (where the caret goes when jumping to it). */
  from: number;
}

export const IMAGE_PLACEMENTS = {
  /** Replaces the whole line (the line holds only the image). */
  replaceLine: 'replace-line',
  /** Shown under the revealed source line while it is being edited. */
  afterLine: 'after-line',
  /** Replaces the image syntax inside a line with other text. */
  inline: 'inline',
  /**
   * Replaces the image syntax that is the only content of a list item line:
   * shown at full size in the item's text column, next to its marker.
   */
  listItem: 'list-item'
} as const;

export type ImagePlacement =
  (typeof IMAGE_PLACEMENTS)[keyof typeof IMAGE_PLACEMENTS];

/** An image row is never a thumbnail inside running text. */
export type ImageRowPlacement = Exclude<
  ImagePlacement,
  typeof IMAGE_PLACEMENTS.inline
>;

/** One image of an image row, with the range of its own `![alt](src)`. */
export interface ImageRowEntry {
  from: number;
  to: number;
  src: string;
  /** Alt text without the `|N` size part. */
  alt: string;
  /** Width from `![alt|N](src)` in CSS pixels, or `null` (natural). */
  width: number | null;
}

export type LivePreviewItem =
  | { kind: 'hide'; from: number; to: number }
  | {
      kind: 'mark';
      from: number;
      to: number;
      className: string;
      href?: string;
    }
  | { kind: 'line'; from: number; className: string }
  | { kind: 'bullet'; from: number; to: number }
  | { kind: 'task'; from: number; to: number; isChecked: boolean }
  | { kind: 'rule'; from: number; to: number }
  | {
      kind: 'image';
      from: number;
      to: number;
      src: string;
      /** Alt text without the `|N` size part. */
      alt: string;
      /** Width from `![alt|N](src)` in CSS pixels, or `null` (natural). */
      width: number | null;
      /** Hanging indent (0.75em units) of the list item the image sits in. */
      indent: number;
      placement: ImagePlacement;
    }
  /**
   * A line holding only 2+ images (after an optional list marker): one row
   * of full-size images side by side. `from`/`to` is the replaced range (or
   * the line end under a revealed line); each image keeps its own range.
   */
  | {
      kind: 'image-row';
      from: number;
      to: number;
      images: ImageRowEntry[];
      /** Hanging indent (0.75em units) of the list item the row sits in. */
      indent: number;
      placement: ImageRowPlacement;
    }
  | {
      kind: 'table';
      from: number;
      to: number;
      table: TableData;
      /** Exact source text of the table lines (`from`..`to`). */
      source: string;
    }
  | {
      kind: 'database';
      from: number;
      to: number;
      databaseId: string;
      /** Other databases in the same note (move targets). */
      siblingDatabaseIds: string[];
    }
  /** A meeting marker line, replaced by the meeting's block. */
  | { kind: 'meeting'; from: number; to: number; meetingId: string }
  | { kind: 'toc'; from: number; to: number; entries: TocEntry[] }
  /** The marker line of a callout, replaced by its header. */
  | {
      kind: 'callout-header';
      from: number;
      to: number;
      marker: CalloutMarker;
      /** Exact text of the marker line. */
      source: string;
    }
  /** Copy button of a fenced block, anchored at the end of its opening fence line. */
  | {
      kind: 'code-copy';
      from: number;
      /** Language word of the info string (`''` when absent). */
      language: string;
      /** Block body without the fence lines. */
      code: string;
    }
  | {
      kind: 'wikilink';
      from: number;
      to: number;
      /** Alias when present, otherwise the target as written. */
      label: string;
      target: string;
      resolution: LinkResolution;
    };

/** Plan items that replace source text (wiki-link chips never overlap them). */
const REPLACING_KINDS: ReadonlySet<LivePreviewItem['kind']> = new Set([
  'hide',
  'bullet',
  'task',
  'rule',
  'image',
  'image-row',
  'table',
  'toc',
  'database',
  'meeting',
  'callout-header'
]);

export interface SelectionSpan {
  from: number;
  to: number;
}

/** Widest list hanging indent with a CSS class (`cm-lp-hang-N`), in 0.75em units. */
const MAX_HANG_UNITS = 16;

/** Parse budget (ms) before falling back to the partial tree. */
const PARSE_BUDGET_MS = 50;

/** Leading list marker(s) of a line: indentation, `-`/`*`/`+`/`1.`, task box. */
const LIST_ITEM_PREFIX =
  /^([ \t]*)(?:([-*+])|(\d{1,9}[.)]))[ \t]+(?:\[[ xX]\][ \t]+)?$/;

/**
 * Hanging indent (0.75em units, as `cm-lp-hang-N`) of a list line whose
 * text before an image is only `prefix`, or `null` when it is not a list
 * marker. Mirrors the marker widths used for list lines.
 */
function listItemIndent(prefix: string): number | null {
  const match = LIST_ITEM_PREFIX.exec(prefix);
  if (!match) {
    return null;
  }
  const markerUnits = match[3] ? Math.max(2, match[3].length + 1) : 2;
  return Math.min(MAX_HANG_UNITS, match[1].length + markerUnits);
}

function rangesTouch(
  spans: ReadonlyArray<SelectionSpan>,
  from: number,
  to: number
): boolean {
  return spans.some(span => span.from <= to && span.to >= from);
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

/**
 * Plans the live preview for `state`. `selection` lists the selection ranges
 * to reveal around (pass an empty list when the editor is not focused).
 * `revealSpans` (the active find match) reveal exactly like the selection,
 * focused or not, and also show a table they touch as source: they come from
 * navigation, never from a click on the table, so swapping it out is safe.
 */
export function planLivePreview(
  state: EditorState,
  selection: ReadonlyArray<SelectionSpan>,
  resolveLink: LinkResolver = UNRESOLVED_LINKS,
  revealSpans: ReadonlyArray<SelectionSpan> = []
): LivePreviewItem[] {
  const items: LivePreviewItem[] = [];
  const doc = state.doc;
  const tree =
    ensureSyntaxTree(state, doc.length, PARSE_BUDGET_MS) ?? syntaxTree(state);
  const revealing =
    revealSpans.length > 0 ? [...selection, ...revealSpans] : selection;
  const lineSpans = revealing.map(span => ({
    from: doc.lineAt(span.from).from,
    to: doc.lineAt(span.to).to
  }));

  const isLineRevealed = (from: number, to: number) =>
    rangesTouch(lineSpans, doc.lineAt(from).from, doc.lineAt(to).to);
  const slice = (from: number, to: number) => doc.sliceString(from, to);

  /** End of `to` plus up to `count` following spaces. */
  function withSpaces(to: number, count: number): number {
    let end = to;
    while (end - to < count && slice(end, end + 1) === ' ') {
      end += 1;
    }
    return end;
  }

  /**
   * Hides a syntax mark (and `trailing` spaces), or mutes it when revealed.
   * With `revealClass`, the revealed mark keeps its trailing spaces and gets
   * that class: CSS hangs it into the left margin so the text never shifts.
   */
  function hideOrMute(
    mark: SyntaxNode,
    isRevealed: boolean,
    trailing = 0,
    revealClass?: string
  ) {
    const end = withSpaces(mark.to, trailing);
    if (isRevealed) {
      items.push({
        kind: 'mark',
        from: mark.from,
        to: revealClass ? end : mark.to,
        className: revealClass
          ? `${LIVE_PREVIEW_CLASSES.syntax} ${revealClass}`
          : LIVE_PREVIEW_CLASSES.syntax
      });
      return;
    }
    items.push({ kind: 'hide', from: mark.from, to: end });
  }

  function addLineClasses(from: number, to: number, className: string) {
    const first = doc.lineAt(from).number;
    const last = doc.lineAt(to).number;
    for (let number = first; number <= last; number += 1) {
      items.push({ kind: 'line', from: doc.line(number).from, className });
    }
  }

  function planInlineDelimited(
    node: SyntaxNode,
    markName: string,
    className: string
  ) {
    items.push({ kind: 'mark', from: node.from, to: node.to, className });
    const isRevealed = isLineRevealed(node.from, node.to);
    for (const mark of childrenOf(node, markName)) {
      hideOrMute(mark, isRevealed);
    }
  }

  /**
   * `==text==` / `=={color}text==` / `=={color:text}text==`: same reveal
   * rules as bold/italic.
   */
  function planHighlight(node: SyntaxNode) {
    const content = highlightContent(node, slice);
    if (!content) {
      return;
    }
    const className = colorSpanClassName(content.style);
    if (className && content.to > content.from) {
      items.push({
        kind: 'mark',
        from: content.from,
        to: content.to,
        className
      });
    }
    const isRevealed = isLineRevealed(node.from, node.to);
    const tag = highlightTagNode(node);
    for (const mark of [...childrenOf(node, HIGHLIGHT_NODES.mark), tag]) {
      if (mark) {
        hideOrMute(mark, isRevealed);
      }
    }
  }

  function planLink(node: SyntaxNode) {
    const url = childrenOf(node, 'URL')[0];
    const marks = childrenOf(node, 'LinkMark');
    if (!url || marks.length < 2) {
      return;
    }
    const href = slice(url.from, url.to);
    const textFrom = marks[0].to;
    const textTo = marks[1].from;
    if (textTo > textFrom) {
      items.push({
        kind: 'mark',
        from: textFrom,
        to: textTo,
        className: LIVE_PREVIEW_CLASSES.link,
        href
      });
    }
    if (isLineRevealed(node.from, node.to)) {
      items.push({
        kind: 'mark',
        from: marks[1].from,
        to: node.to,
        className: LIVE_PREVIEW_CLASSES.syntax
      });
      items.push({
        kind: 'mark',
        from: marks[0].from,
        to: marks[0].to,
        className: LIVE_PREVIEW_CLASSES.syntax
      });
      return;
    }
    items.push({ kind: 'hide', from: marks[0].from, to: marks[0].to });
    items.push({ kind: 'hide', from: marks[1].from, to: node.to });
  }

  /** Source, alt and `|N` width of an `Image` node (`null` without a URL). */
  function imageEntryOf(node: SyntaxNode): ImageRowEntry | null {
    const url = childrenOf(node, 'URL')[0];
    const marks = childrenOf(node, 'LinkMark');
    if (!url || marks.length < 2) {
      return null;
    }
    const { text: alt, width } = parseImageAlt(
      slice(marks[0].to, marks[1].from)
    );
    return {
      from: node.from,
      to: node.to,
      src: slice(url.from, url.to),
      alt,
      width
    };
  }

  /**
   * The row of `line` when its only content (after an optional list marker)
   * is 2+ images separated by blanks, or `null`. Only sibling images count,
   * and everything between them must be blank, so an image nested in other
   * syntax (a link, emphasis, a quote, a table) never forms a row.
   */
  function imageRowOf(
    node: SyntaxNode,
    line: Line
  ): Extract<LivePreviewItem, { kind: 'image-row' }> | null {
    let first = node;
    for (
      let previous = node.prevSibling;
      previous && previous.from >= line.from;
      previous = previous.prevSibling
    ) {
      first = previous;
    }
    const nodes: SyntaxNode[] = [];
    for (
      let sibling: SyntaxNode | null = first;
      sibling && sibling.to <= line.to;
      sibling = sibling.nextSibling
    ) {
      if (sibling.name === 'Image') {
        nodes.push(sibling);
      }
    }
    if (nodes.length < 2) {
      return null;
    }
    const prefix = slice(line.from, nodes[0].from);
    const isBlankPrefix = prefix.trim() === '';
    const listIndent = isBlankPrefix ? null : listItemIndent(prefix);
    if (!isBlankPrefix && listIndent === null) {
      return null;
    }
    const images: ImageRowEntry[] = [];
    let end = nodes[0].from;
    for (const imageNode of nodes) {
      const entry = imageEntryOf(imageNode);
      if (!entry || slice(end, imageNode.from).trim() !== '') {
        return null;
      }
      images.push(entry);
      end = imageNode.to;
    }
    if (slice(end, line.to).trim() !== '') {
      return null;
    }
    const row = { kind: 'image-row', images, indent: listIndent ?? 0 } as const;
    if (isLineRevealed(line.from, line.to)) {
      return {
        ...row,
        from: line.to,
        to: line.to,
        placement: IMAGE_PLACEMENTS.afterLine
      };
    }
    if (listIndent !== null) {
      // The marker stays: only the image syntax is replaced.
      return {
        ...row,
        from: images[0].from,
        to: end,
        placement: IMAGE_PLACEMENTS.listItem
      };
    }
    return {
      ...row,
      from: line.from,
      to: line.to,
      placement: IMAGE_PLACEMENTS.replaceLine
    };
  }

  /** Whether each line start seen so far is an image row. */
  const imageRowLines = new Map<number, boolean>();

  /**
   * Plans the image row of the line holding `node` (once per line, on its
   * first image). Returns whether the line is a row, so that its images are
   * not planned one by one.
   */
  function planImageRow(node: SyntaxNode): boolean {
    const line = doc.lineAt(node.from);
    const known = imageRowLines.get(line.from);
    if (known !== undefined) {
      return known;
    }
    const row = imageRowOf(node, line);
    imageRowLines.set(line.from, row !== null);
    if (row) {
      items.push(row);
    }
    return row !== null;
  }

  function planImage(node: SyntaxNode) {
    if (planImageRow(node)) {
      return;
    }
    const entry = imageEntryOf(node);
    if (!entry) {
      return;
    }
    const line = doc.lineAt(node.from);
    const isSingleLine = doc.lineAt(node.to).number === line.number;
    const isWholeLine =
      isSingleLine && line.text.trim() === slice(node.from, node.to);
    const listIndent =
      isSingleLine && slice(node.to, line.to).trim() === ''
        ? listItemIndent(slice(line.from, node.from))
        : null;
    const isRevealed = isLineRevealed(node.from, node.to);
    const image = { src: entry.src, alt: entry.alt, width: entry.width };
    if (isWholeLine || (listIndent !== null && isRevealed)) {
      items.push({
        kind: 'image',
        from: isRevealed ? line.to : line.from,
        to: line.to,
        ...image,
        indent: listIndent ?? 0,
        placement: isRevealed
          ? IMAGE_PLACEMENTS.afterLine
          : IMAGE_PLACEMENTS.replaceLine
      });
      return;
    }
    if (!isRevealed) {
      items.push({
        kind: 'image',
        from: node.from,
        to: node.to,
        ...image,
        indent: listIndent ?? 0,
        placement:
          listIndent === null
            ? IMAGE_PLACEMENTS.inline
            : IMAGE_PLACEMENTS.listItem
      });
    }
  }

  /**
   * Leading indentation of a nested list line, split at each ancestor
   * marker column (one chunk per nesting level). Chunks are marks over
   * the real spaces (nothing hidden), so revealing never moves the text.
   */
  function planListIndent(node: SyntaxNode, line: { from: number }) {
    let start = node.from;
    while (start > line.from && /[ \t]/.test(slice(start - 1, start))) {
      start -= 1;
    }
    const columns: { at: number; isOrdered: boolean }[] = [];
    for (
      let item = node.parent?.parent?.parent ?? null;
      item;
      item = item.parent?.parent ?? null
    ) {
      if (item.name !== 'ListItem') {
        break;
      }
      const mark = childrenOf(item, 'ListMark')[0];
      if (!mark) {
        break;
      }
      // The ancestor marker's column, projected onto this line.
      const at = line.from + (mark.from - doc.lineAt(mark.from).from);
      if (at >= start && at < node.from) {
        columns.push({
          at,
          isOrdered: item.parent?.name === 'OrderedList'
        });
      }
    }
    columns.sort((a, b) => a.at - b.at);
    if (columns.length === 0 || columns[0].at > start) {
      columns.unshift({ at: start, isOrdered: false });
    }
    columns.forEach((column, index) => {
      const to = index + 1 < columns.length ? columns[index + 1].at : node.from;
      if (to > column.at) {
        items.push({
          kind: 'mark',
          from: column.at,
          to,
          className: column.isOrdered
            ? `${LIVE_PREVIEW_CLASSES.listIndent} ${LIVE_PREVIEW_CLASSES.listIndent}--ordered`
            : LIVE_PREVIEW_CLASSES.listIndent
        });
      }
    });
    return node.from - start;
  }

  const orderedWidths = new Map<number, number>();

  /** Widest `N. ` marker (with its space) among the items of `list`, ≥ 2. */
  function orderedMarkerUnits(list: SyntaxNode): number {
    const cached = orderedWidths.get(list.from);
    if (cached !== undefined) {
      return cached;
    }
    let widest = 2;
    for (const item of childrenOf(list, 'ListItem')) {
      const mark = childrenOf(item, 'ListMark')[0];
      if (mark) {
        widest = Math.max(widest, withSpaces(mark.to, 1) - mark.from);
      }
    }
    orderedWidths.set(list.from, widest);
    return widest;
  }

  function planListMark(node: SyntaxNode) {
    const item = node.parent;
    const list = item?.parent;
    const task = node.nextSibling?.name === 'Task' ? node.nextSibling : null;
    const line = doc.lineAt(node.from);
    const indentColumns = planListIndent(node, line);
    const markerEnd = withSpaces(node.to, 1);
    const marker = task ? childrenOf(task, 'TaskMarker')[0] : undefined;
    // Marker width in 0.75em units: bullet 2, task 2, ordered = the chars of
    // the widest number in its list, so "9." and "10." share one text column.
    const markerUnits = marker
      ? 2
      : list?.name === 'OrderedList'
        ? orderedMarkerUnits(list)
        : 2;
    const hang = Math.min(MAX_HANG_UNITS, indentColumns + markerUnits);
    items.push({
      kind: 'line',
      from: line.from,
      className: `${LIVE_PREVIEW_CLASSES.listLine} cm-lp-hang-${hang}`
    });
    if (task) {
      if (!marker) {
        return;
      }
      const isChecked = /\[[xX]\]/.test(slice(marker.from, marker.to));
      const taskEnd = withSpaces(marker.to, 1);
      if (isChecked) {
        items.push({
          kind: 'mark',
          from: taskEnd,
          to: line.to,
          className: LIVE_PREVIEW_CLASSES.taskDone
        });
      }
      if (rangesTouch(revealing, node.from, marker.to)) {
        items.push({
          kind: 'mark',
          from: node.from,
          to: taskEnd,
          className: `${LIVE_PREVIEW_CLASSES.syntax} ${LIVE_PREVIEW_CLASSES.taskSource}`
        });
      } else {
        items.push({ kind: 'task', from: node.from, to: taskEnd, isChecked });
      }
      return;
    }
    if (list?.name === 'OrderedList') {
      items.push({
        kind: 'mark',
        from: node.from,
        to: markerEnd,
        className: `${LIVE_PREVIEW_CLASSES.orderedMark} cm-lp-marker-w${Math.min(markerUnits, 8)}`
      });
      return;
    }
    if (rangesTouch(revealing, node.from, node.to)) {
      items.push({
        kind: 'mark',
        from: node.from,
        to: markerEnd,
        className: `${LIVE_PREVIEW_CLASSES.syntax} ${LIVE_PREVIEW_CLASSES.bulletSource}`
      });
    } else {
      items.push({ kind: 'bullet', from: node.from, to: markerEnd });
    }
  }

  function planFencedCode(node: SyntaxNode) {
    const firstLine = doc.lineAt(node.from);
    const lastLine = doc.lineAt(node.to);
    addLineClasses(node.from, node.to, LIVE_PREVIEW_CLASSES.codeBlock);
    items.push({
      kind: 'line',
      from: firstLine.from,
      className: LIVE_PREVIEW_CLASSES.codeBlockFirst
    });
    items.push({
      kind: 'line',
      from: lastLine.from,
      className: LIVE_PREVIEW_CLASSES.codeBlockLast
    });
    const isRevealed = isLineRevealed(node.from, node.to);
    if (!isRevealed) {
      // Fence lines collapse to padding while the block is rendered.
      for (const mark of childrenOf(node, 'CodeMark')) {
        items.push({
          kind: 'line',
          from: doc.lineAt(mark.from).from,
          className: LIVE_PREVIEW_CLASSES.fenceHidden
        });
      }
    }
    for (const mark of childrenOf(node, 'CodeMark')) {
      hideOrMute(mark, isRevealed);
    }
    const info = childrenOf(node, 'CodeInfo')[0];
    const body = childrenOf(node, 'CodeText')[0];
    items.push({
      kind: 'code-copy',
      from: firstLine.to,
      language: info ? codeInfoWord(slice(info.from, info.to)) : '',
      code: body ? slice(body.from, body.to).replace(/\n$/, '') : ''
    });
    // The language stays visible as a small label on the fence row.
    for (const info of childrenOf(node, 'CodeInfo')) {
      items.push({
        kind: 'mark',
        from: info.from,
        to: info.to,
        className: isRevealed
          ? LIVE_PREVIEW_CLASSES.syntax
          : LIVE_PREVIEW_CLASSES.codeLang
      });
    }
  }

  /**
   * A `autumn-database` fence renders as its table while the caret is off
   * it; any other fence (or a revealed one) keeps the code plan.
   */
  function planDatabaseFence(node: SyntaxNode): boolean {
    const databaseId = parseDatabaseFence(doc.sliceString(node.from, node.to));
    // Never revealed by the caret: a click on the table moves the selection
    // into the fence, and swapping the widget out would swallow that click.
    if (!databaseId) {
      return false;
    }
    const siblingDatabaseIds = findDatabaseBlocks(doc.toString()).map(
      block => block.databaseId
    );
    items.push({
      kind: 'database',
      from: node.from,
      to: node.to,
      databaseId,
      siblingDatabaseIds
    });
    return true;
  }

  /**
   * A meeting marker line renders as the meeting's block. Like a database,
   * never revealed by the caret: clicks inside the block would move the
   * selection onto the line and swap the block out. Raw mode shows the line.
   */
  function planMeetingMarker(node: SyntaxNode): boolean {
    const line = doc.lineAt(node.from);
    if (line.from !== node.from || doc.lineAt(node.to).number !== line.number) {
      return false;
    }
    const meetingId = parseMeetingMarkerLine(line.text);
    if (meetingId === null) {
      return false;
    }
    items.push({ kind: 'meeting', from: line.from, to: line.to, meetingId });
    return true;
  }

  function planTable(node: SyntaxNode) {
    const from = doc.lineAt(node.from).from;
    const to = doc.lineAt(node.to).to;
    // Tables never reveal as source on selection: they stay editable in place.
    // Only a table that cannot be parsed, or one holding a reveal span (the
    // active find match), keeps its raw source.
    const headerNode = childrenOf(node, 'TableHeader')[0];
    const delimiter = headerNode
      ? doc.lineAt(headerNode.to).number + 1
      : doc.lineAt(node.from).number + 1;
    const delimiterText =
      delimiter <= doc.lines ? doc.line(delimiter).text : '';
    if (
      !headerNode ||
      !GFM_DELIMITER_ROW.test(delimiterText) ||
      rangesTouch(revealSpans, from, to)
    ) {
      addLineClasses(from, to, LIVE_PREVIEW_CLASSES.tableSource);
      return;
    }
    const cellsOf = (row: SyntaxNode) =>
      childrenOf(row, 'TableCell').map(cell =>
        slice(cell.from, cell.to).trim()
      );
    const header = cellsOf(headerNode);
    const rows = childrenOf(node, 'TableRow').map(cellsOf);
    const alignments = splitTableRow(delimiterText).map(parseAlignment);
    items.push({
      kind: 'table',
      from,
      to,
      table: { header, rows, alignments },
      source: slice(from, to)
    });
  }

  /** Line starts of every callout line, and of its marker line alone. */
  const calloutLines = new Set<number>();
  const calloutMarkerLines = new Set<number>();

  /**
   * A blockquote whose first line is a callout marker is a tinted box. Its
   * marker line becomes the header (icon and style control) unless the caret
   * is on it; the body stays live text. Never revealed as a whole.
   *
   * With a body, the marker line is a zero-height row and the header is placed
   * over the first body line, so the icon shares that line with the text. Body
   * lines hang past the icon. A callout with no body keeps the header in flow.
   */
  function planCallout(node: SyntaxNode): boolean {
    const first = doc.lineAt(node.from);
    const marker = parseCalloutMarker(first.text);
    if (!marker) {
      return false;
    }
    const last = doc.lineAt(node.to);
    /*
     * The marker line is never shown as source: the header always stands in
     * for it, so a click on the callout can never swap the block for raw
     * syntax and make it jump in height.
     */
    const hasHeader = true;
    let hasBodyText = false;
    for (let number = first.number + 1; number <= last.number; number += 1) {
      if (
        doc
          .line(number)
          .text.replace(/^[ \t]*>[ \t]?/, '')
          .trim() !== ''
      ) {
        hasBodyText = true;
        break;
      }
    }
    /* A callout with no body text is one row, whether or not blank quoted
     * lines are left inside it. */
    const isSolo = !hasBodyText;
    calloutMarkerLines.add(first.from);
    for (let number = first.number; number <= last.number; number += 1) {
      const line = doc.line(number);
      calloutLines.add(line.from);
      const isMarker = number === first.number;
      const isBlankBody =
        !isMarker && line.text.replace(/^[ \t]*>[ \t]?/, '').trim() === '';
      const isLastLine = number === last.number || isSolo;
      const className = [
        LIVE_PREVIEW_CLASSES.callout,
        `${LIVE_PREVIEW_CLASSES.callout}--${marker.color}`,
        number === first.number ? LIVE_PREVIEW_CLASSES.calloutFirst : '',
        isBlankBody
          ? LIVE_PREVIEW_CLASSES.calloutBlank
          : isMarker
            ? ''
            : LIVE_PREVIEW_CLASSES.calloutBody,
        isLastLine ? LIVE_PREVIEW_CLASSES.calloutLast : '',
        isMarker && hasHeader ? LIVE_PREVIEW_CLASSES.calloutHeader : '',
        isMarker && hasHeader && isSolo ? LIVE_PREVIEW_CLASSES.calloutSolo : ''
      ]
        .filter(Boolean)
        .join(' ');
      items.push({ kind: 'line', from: line.from, className });
    }
    if (hasHeader) {
      items.push({
        kind: 'callout-header',
        from: first.from,
        to: first.to,
        marker,
        source: first.text
      });
    }
    return true;
  }

  tree.iterate({
    enter: ref => {
      const node = ref.node;
      const name = node.name;
      const headingLevel = /^(?:ATX|Setext)Heading([1-6])$/.exec(name);
      if (headingLevel) {
        items.push({
          kind: 'line',
          from: doc.lineAt(node.from).from,
          className: `${LIVE_PREVIEW_CLASSES.heading} cm-lp-h${headingLevel[1]}`
        });
        const isRevealed = isLineRevealed(node.from, node.to);
        for (const mark of childrenOf(node, 'HeaderMark')) {
          if (name.startsWith('Setext')) {
            hideOrMute(mark, true);
          } else {
            hideOrMute(mark, isRevealed, 1, LIVE_PREVIEW_CLASSES.headingMark);
          }
        }
        return undefined;
      }
      switch (name) {
        case 'Emphasis':
          planInlineDelimited(
            node,
            'EmphasisMark',
            LIVE_PREVIEW_CLASSES.emphasis
          );
          return undefined;
        case 'StrongEmphasis':
          planInlineDelimited(
            node,
            'EmphasisMark',
            LIVE_PREVIEW_CLASSES.strong
          );
          return undefined;
        case 'Strikethrough':
          planInlineDelimited(
            node,
            'StrikethroughMark',
            LIVE_PREVIEW_CLASSES.strike
          );
          return undefined;
        case UNDERLINE_NODES.underline:
          planInlineDelimited(
            node,
            UNDERLINE_NODES.mark,
            LIVE_PREVIEW_CLASSES.underline
          );
          return undefined;
        case HIGHLIGHT_NODES.highlight:
          planHighlight(node);
          return undefined;
        case 'InlineCode':
          planInlineDelimited(
            node,
            'CodeMark',
            LIVE_PREVIEW_CLASSES.inlineCode
          );
          return false;
        case 'Link':
          planLink(node);
          return undefined;
        case 'Autolink': {
          const url = childrenOf(node, 'URL')[0];
          if (url) {
            items.push({
              kind: 'mark',
              from: url.from,
              to: url.to,
              className: LIVE_PREVIEW_CLASSES.link,
              href: slice(url.from, url.to)
            });
          }
          const isRevealed = isLineRevealed(node.from, node.to);
          for (const mark of childrenOf(node, 'LinkMark')) {
            hideOrMute(mark, isRevealed);
          }
          return false;
        }
        case 'URL': {
          const parent = node.parent?.name;
          if (
            parent !== 'Link' &&
            parent !== 'Image' &&
            parent !== 'Autolink'
          ) {
            items.push({
              kind: 'mark',
              from: node.from,
              to: node.to,
              className: LIVE_PREVIEW_CLASSES.link,
              href: slice(node.from, node.to)
            });
          }
          return undefined;
        }
        case 'Image':
          planImage(node);
          return false;
        case 'ListMark':
          planListMark(node);
          return undefined;
        case 'Blockquote':
          if (!planCallout(node)) {
            addLineClasses(node.from, node.to, LIVE_PREVIEW_CLASSES.quote);
          }
          return undefined;
        case 'QuoteMark':
          // The marker line is its header (or stays raw while the caret is on
          // it). Body lines of a callout never show their quote marks.
          if (calloutMarkerLines.has(doc.lineAt(node.from).from)) {
            return undefined;
          }
          if (calloutLines.has(doc.lineAt(node.from).from)) {
            hideOrMute(node, false, 1);
            return undefined;
          }
          // Blockquotes keep their original look and reveal behaviour.
          hideOrMute(node, isLineRevealed(node.from, node.to), 1);
          return undefined;
        case 'HorizontalRule':
          items.push({
            kind: 'line',
            from: doc.lineAt(node.from).from,
            className: LIVE_PREVIEW_CLASSES.ruleLine
          });
          if (isLineRevealed(node.from, node.to)) {
            items.push({
              kind: 'mark',
              from: node.from,
              to: node.to,
              className: LIVE_PREVIEW_CLASSES.syntax
            });
          } else {
            items.push({ kind: 'rule', from: node.from, to: node.to });
          }
          return undefined;
        case 'FencedCode':
          if (!planDatabaseFence(node)) {
            planFencedCode(node);
          }
          return false;
        case 'CodeBlock':
          addLineClasses(node.from, node.to, LIVE_PREVIEW_CLASSES.codeBlock);
          return false;
        case 'Table':
          planTable(node);
          return false;
        case 'HTMLBlock':
        case 'CommentBlock':
          // Raw HTML is never rendered; it stays visible as source text.
          // A meeting marker line is the one comment shown as a block.
          planMeetingMarker(node);
          return false;
        case 'HTMLTag':
          return false;
        default:
          return undefined;
      }
    }
  });
  planTableOfContents(items, state, tree, isLineRevealed);
  planWikilinks(items, doc.toString(), revealing, resolveLink);
  return items;
}

/**
 * Raw mode: the colored background of every highlight and the color of
 * colored text (its `==` and tag stay visible, muted by the token
 * highlighter). Code never holds one.
 */
export function planRawHighlights(state: EditorState): LivePreviewItem[] {
  const items: LivePreviewItem[] = [];
  const tree =
    ensureSyntaxTree(state, state.doc.length, PARSE_BUDGET_MS) ??
    syntaxTree(state);
  const slice = (from: number, to: number) => state.sliceDoc(from, to);
  tree.iterate({
    enter: ref => {
      if (LITERAL_BLOCKS.has(ref.name) || ref.name === 'InlineCode') {
        return false;
      }
      if (ref.name !== HIGHLIGHT_NODES.highlight) {
        return undefined;
      }
      const content = highlightContent(ref.node, slice);
      const className = content ? colorSpanClassName(content.style) : null;
      if (content && className && content.to > content.from) {
        items.push({
          kind: 'mark',
          from: content.from,
          to: content.to,
          className
        });
      }
      return undefined;
    }
  });
  return items;
}

/** A line holding only `[TOC]` (any case, surrounding blanks allowed). */
const TOC_LINE_PATTERN = /^[ \t]*\[toc\][ \t]*$/i;

/** Blocks whose content is literal text: a `[TOC]` inside them stays text. */
const LITERAL_BLOCKS: ReadonlySet<string> = new Set([
  'FencedCode',
  'CodeBlock',
  'HTMLBlock',
  'CommentBlock'
]);

/** Inline syntax left out of a heading's plain text. */
const HEADING_SYNTAX_NODES: ReadonlySet<string> = new Set([
  'HeaderMark',
  'EmphasisMark',
  'CodeMark',
  'StrikethroughMark',
  'HighlightMark',
  'HighlightColor',
  'TextColor',
  'UnderlineMark',
  'LinkMark',
  'URL',
  'LinkTitle',
  'LinkLabel'
]);

function isInsideLiteralBlock(tree: Tree, pos: number): boolean {
  for (
    let node: SyntaxNode | null = tree.resolveInner(pos, 1);
    node;
    node = node.parent
  ) {
    if (LITERAL_BLOCKS.has(node.name)) {
      return true;
    }
  }
  return false;
}

/** A source range dropped (or swapped for `text`) from a heading's plain text. */
interface TextSubstitution {
  from: number;
  to: number;
  text: string;
}

function collectSyntaxRanges(node: SyntaxNode, into: TextSubstitution[]) {
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === 'Escape') {
      into.push({ from: child.from, to: child.from + 1, text: '' });
    } else if (HEADING_SYNTAX_NODES.has(child.name)) {
      into.push({ from: child.from, to: child.to, text: '' });
    } else {
      collectSyntaxRanges(child, into);
    }
  }
}

/** Read access to the text a syntax tree was parsed from. */
export interface TocTextSource {
  slice: (from: number, to: number) => string;
  /** Start of the line holding `pos`. */
  lineStart: (pos: number) => number;
}

/**
 * Plain text of a heading: its source minus Markdown syntax marks, with
 * wiki-links shown as their alias (or target), like the rendered chips.
 */
function plainTextOf(text: TocTextSource, node: SyntaxNode): string {
  const source = text.slice(node.from, node.to);
  const links: TextSubstitution[] = extractLinks(source).map(link => ({
    from: node.from + link.from,
    to: node.from + link.to,
    text: link.alias ?? link.target
  }));
  const marks: TextSubstitution[] = [];
  collectSyntaxRanges(node, marks);
  const substitutions = [
    ...links,
    ...marks.filter(
      mark => !links.some(link => link.from < mark.to && link.to > mark.from)
    )
  ].sort((a, b) => a.from - b.from);
  let plain = '';
  let pos = node.from;
  for (const substitution of substitutions) {
    if (substitution.from < pos) {
      continue;
    }
    plain += text.slice(pos, substitution.from) + substitution.text;
    pos = substitution.to;
  }
  return plain + text.slice(pos, node.to);
}

/**
 * The ATX headings (`#`…`######`) of the document in order, with their
 * inline Markdown stripped. Code and HTML blocks are skipped (including any
 * nested-language tree mounted inside them); empty headings are skipped.
 */
export function collectTocHeadings(
  state: EditorState,
  tree: Tree = ensureSyntaxTree(state, state.doc.length, PARSE_BUDGET_MS) ??
    syntaxTree(state)
): TocHeading[] {
  return collectTocHeadingsInTree(tree, {
    slice: (from, to) => state.sliceDoc(from, to),
    lineStart: pos => state.doc.lineAt(pos).from
  });
}

/** `collectTocHeadings` for any text parsed with the note dialect. */
export function collectTocHeadingsInTree(
  tree: Tree,
  text: TocTextSource
): TocHeading[] {
  const headings: TocHeading[] = [];
  tree.iterate({
    enter: ref => {
      // Code may hold a nested grammar (a ```md block has its own headings).
      if (LITERAL_BLOCKS.has(ref.name)) {
        return false;
      }
      const level = /^ATXHeading([1-6])$/.exec(ref.name);
      if (!level) {
        return undefined;
      }
      const plain = plainTextOf(text, ref.node).replace(/\s+/g, ' ').trim();
      if (plain) {
        headings.push({
          level: Number(level[1]),
          text: plain,
          from: text.lineStart(ref.from)
        });
      }
      return false;
    }
  });
  return headings;
}

/**
 * Outline numbers for a sequence of heading levels, nested by level: a
 * deeper heading opens a sub-list under the previous one, a shallower one
 * closes sub-lists. Skipped levels nest one step (`#` then `###` → `1.1`),
 * and numbering continues across them (`#`, `###`, `##` → `1.`, `1.1`,
 * `1.2`). Top-level numbers end with a dot.
 */
export function numberTocEntries(
  levels: ReadonlyArray<number>
): Array<{ depth: number; number: string }> {
  const stack: Array<{ level: number; count: number }> = [];
  return levels.map(level => {
    let carried = 0;
    while (stack.length > 0 && stack[stack.length - 1].level > level) {
      carried = stack.pop()?.count ?? 0;
    }
    const top = stack[stack.length - 1];
    if (top && top.level === level) {
      top.count += 1;
    } else {
      stack.push({ level, count: carried + 1 });
    }
    const counts = stack.map(entry => entry.count);
    return {
      depth: stack.length - 1,
      number: counts.length === 1 ? `${counts[0]}.` : counts.join('.')
    };
  });
}

/** Builds the rendered entries of a `[TOC]` block from the headings. */
export function tocEntriesOf(headings: ReadonlyArray<TocHeading>): TocEntry[] {
  const numbers = numberTocEntries(headings.map(heading => heading.level));
  return headings.map((heading, index) => ({
    level: heading.level,
    depth: numbers[index].depth,
    number: numbers[index].number,
    text: heading.text
  }));
}

/**
 * `[TOC]` lines (outside code) render as a table of contents while the
 * selection is elsewhere, and as muted source while it touches the line.
 */
function planTableOfContents(
  items: LivePreviewItem[],
  state: EditorState,
  tree: Tree,
  isLineRevealed: (from: number, to: number) => boolean
) {
  const doc = state.doc;
  let entries: TocEntry[] | null = null;
  for (let number = 1; number <= doc.lines; number += 1) {
    const line = doc.line(number);
    if (!TOC_LINE_PATTERN.test(line.text)) {
      continue;
    }
    const start = line.from + (line.text.length - line.text.trimStart().length);
    if (isInsideLiteralBlock(tree, start)) {
      continue;
    }
    if (isLineRevealed(line.from, line.to)) {
      items.push({
        kind: 'mark',
        from: line.from,
        to: line.to,
        className: `${LIVE_PREVIEW_CLASSES.syntax} ${LIVE_PREVIEW_CLASSES.tocSource}`
      });
      continue;
    }
    entries ??= tocEntriesOf(collectTocHeadings(state, tree));
    items.push({ kind: 'toc', from: line.from, to: line.to, entries });
  }
}

/**
 * Wiki-links (contract §9.1, same grammar as the link index): a chip while
 * the selection is elsewhere, styled source while it touches the link. Links
 * overlapping other replaced syntax (tables, images...) are left to it.
 */
function planWikilinks(
  items: LivePreviewItem[],
  text: string,
  selection: ReadonlyArray<SelectionSpan>,
  resolveLink: LinkResolver
) {
  const replaced = items
    .filter(item => REPLACING_KINDS.has(item.kind))
    .map(item => ({
      from: item.from,
      to: 'to' in item ? item.to : item.from
    }));
  for (const link of extractLinks(text)) {
    if (replaced.some(range => range.from < link.to && range.to > link.from)) {
      continue;
    }
    const resolution = resolveLink(link.target);
    if (!rangesTouch(selection, link.from, link.to)) {
      items.push({
        kind: 'wikilink',
        from: link.from,
        to: link.to,
        label: link.alias ?? link.target,
        target: link.target,
        resolution
      });
      continue;
    }
    items.push(
      {
        kind: 'mark',
        from: link.from,
        to: link.from + 2,
        className: LIVE_PREVIEW_CLASSES.syntax
      },
      {
        kind: 'mark',
        from: link.targetFrom,
        to: link.targetTo,
        className: wikilinkClassName(resolution.state)
      },
      {
        kind: 'mark',
        from: link.targetTo,
        to: link.to,
        className: LIVE_PREVIEW_CLASSES.syntax
      }
    );
  }
}

/** Text edit that flips a task marker (`[ ]` ↔ `[x]`) on one line. */
export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

const TASK_LINE_PATTERN = /^(\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+\[)([ xX])\]/;

/**
 * Change that toggles the task checkbox of the line starting at `lineFrom`,
 * or `null` when the line is not a task list item. Only the single marker
 * character is replaced, so the rest of the source stays byte-identical.
 */
export function taskToggleChange(
  lineText: string,
  lineFrom: number
): TextChange | null {
  const match = TASK_LINE_PATTERN.exec(lineText);
  if (!match) {
    return null;
  }
  const at = lineFrom + match[1].length;
  return { from: at, to: at + 1, insert: match[2] === ' ' ? 'x' : ' ' };
}

/**
 * Minimal single replacement turning `current` into `next` (common prefix
 * and suffix are kept), so external refreshes keep the caret where it was.
 */
export function documentReplacement(
  current: string,
  next: string
): TextChange | null {
  if (current === next) {
    return null;
  }
  const maxPrefix = Math.min(current.length, next.length);
  let prefix = 0;
  while (prefix < maxPrefix && current[prefix] === next[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  const maxSuffix = maxPrefix - prefix;
  while (
    suffix < maxSuffix &&
    current[current.length - 1 - suffix] === next[next.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  return {
    from: prefix,
    to: current.length - suffix,
    insert: next.slice(prefix, next.length - suffix)
  };
}
