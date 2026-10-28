import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';
import { extractLinks } from '../model/wikilink';
import { LINK_STATES } from '../model/link-resolution';
import type { LinkResolution } from '../model/link-resolution';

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
 * editor is unfocused.
 */

export const LIVE_PREVIEW_CLASSES = {
  syntax: 'cm-lp-syntax',
  heading: 'cm-lp-heading',
  emphasis: 'cm-lp-em',
  strong: 'cm-lp-strong',
  strike: 'cm-lp-strike',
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
  wikilink: 'cm-wikilink'
} as const;

/** Class of a revealed (or raw-mode) wiki-link target for its resolution state. */
export function wikilinkClassName(state: LinkResolution['state']): string {
  return `${LIVE_PREVIEW_CLASSES.wikilink} ${LIVE_PREVIEW_CLASSES.wikilink}--${state}`;
}

/** Resolves a link target; injected so the plan stays pure. */
export type LinkResolver = (target: string) => LinkResolution;

const UNRESOLVED_LINKS: LinkResolver = () => ({
  state: LINK_STATES.unresolved,
  noteId: null,
  matchCount: 0
});

export type TableAlignment = 'left' | 'center' | 'right' | null;

export interface TableData {
  header: string[];
  rows: string[][];
  alignments: TableAlignment[];
}

export const IMAGE_PLACEMENTS = {
  /** Replaces the whole line (the line holds only the image). */
  replaceLine: 'replace-line',
  /** Shown under the revealed source line while it is being edited. */
  afterLine: 'after-line',
  /** Replaces the image syntax inside a line with other text. */
  inline: 'inline'
} as const;

export type ImagePlacement =
  (typeof IMAGE_PLACEMENTS)[keyof typeof IMAGE_PLACEMENTS];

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
      alt: string;
      placement: ImagePlacement;
    }
  | { kind: 'table'; from: number; to: number; table: TableData }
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
  'table'
]);

export interface SelectionSpan {
  from: number;
  to: number;
}

/** Widest list hanging indent with a CSS class (`cm-lp-hang-N`), in 0.75em units. */
const MAX_HANG_UNITS = 16;

/** Parse budget (ms) before falling back to the partial tree. */
const PARSE_BUDGET_MS = 50;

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

function parseAlignment(cell: string): TableAlignment {
  const trimmed = cell.trim();
  const starts = trimmed.startsWith(':');
  const ends = trimmed.endsWith(':');
  if (starts && ends) {
    return 'center';
  }
  if (ends) {
    return 'right';
  }
  return starts ? 'left' : null;
}

/** Splits a GFM delimiter row (`| :-- | --: |`) into cell texts. */
function splitTableRow(text: string): string[] {
  let body = text.trim();
  if (body.startsWith('|')) {
    body = body.slice(1);
  }
  if (body.endsWith('|') && !body.endsWith('\\|')) {
    body = body.slice(0, -1);
  }
  return body.split(/(?<!\\)\|/).map(cell => cell.trim());
}

/**
 * Plans the live preview for `state`. `selection` lists the selection ranges
 * to reveal around (pass an empty list when the editor is not focused).
 */
export function planLivePreview(
  state: EditorState,
  selection: ReadonlyArray<SelectionSpan>,
  resolveLink: LinkResolver = UNRESOLVED_LINKS
): LivePreviewItem[] {
  const items: LivePreviewItem[] = [];
  const doc = state.doc;
  const tree =
    ensureSyntaxTree(state, doc.length, PARSE_BUDGET_MS) ?? syntaxTree(state);
  const lineSpans = selection.map(span => ({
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

  function planImage(node: SyntaxNode) {
    const url = childrenOf(node, 'URL')[0];
    const marks = childrenOf(node, 'LinkMark');
    if (!url || marks.length < 2) {
      return;
    }
    const src = slice(url.from, url.to);
    const alt = slice(marks[0].to, marks[1].from);
    const line = doc.lineAt(node.from);
    const isWholeLine =
      line.text.trim() === slice(node.from, node.to) &&
      doc.lineAt(node.to).number === line.number;
    const isRevealed = isLineRevealed(node.from, node.to);
    if (isWholeLine) {
      items.push({
        kind: 'image',
        from: isRevealed ? line.to : line.from,
        to: line.to,
        src,
        alt,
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
        src,
        alt,
        placement: IMAGE_PLACEMENTS.inline
      });
    }
  }

  /**
   * Leading indentation of a nested list line, split at each ancestor
   * marker column: every chunk draws one indent guide. Chunks are marks over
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

  function planListMark(node: SyntaxNode) {
    const item = node.parent;
    const list = item?.parent;
    const task = node.nextSibling?.name === 'Task' ? node.nextSibling : null;
    const line = doc.lineAt(node.from);
    const indentColumns = planListIndent(node, line);
    const markerEnd = withSpaces(node.to, 1);
    const marker = task ? childrenOf(task, 'TaskMarker')[0] : undefined;
    // Marker width in 0.75em units: bullet 2, task 3, ordered = its chars.
    const markerUnits = marker
      ? 3
      : list?.name === 'OrderedList'
        ? Math.max(2, markerEnd - node.from)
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
      if (rangesTouch(selection, node.from, marker.to)) {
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
    if (rangesTouch(selection, node.from, node.to)) {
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

  function planTable(node: SyntaxNode) {
    const from = doc.lineAt(node.from).from;
    const to = doc.lineAt(node.to).to;
    if (isLineRevealed(from, to)) {
      addLineClasses(from, to, LIVE_PREVIEW_CLASSES.tableSource);
      return;
    }
    const cellsOf = (row: SyntaxNode) =>
      childrenOf(row, 'TableCell').map(cell =>
        slice(cell.from, cell.to).trim()
      );
    const headerNode = childrenOf(node, 'TableHeader')[0];
    const header = headerNode ? cellsOf(headerNode) : [];
    const rows = childrenOf(node, 'TableRow').map(cellsOf);
    const delimiter = headerNode
      ? doc.lineAt(headerNode.to).number + 1
      : doc.lineAt(node.from).number + 1;
    const alignments =
      delimiter <= doc.lines
        ? splitTableRow(doc.line(delimiter).text).map(parseAlignment)
        : [];
    items.push({
      kind: 'table',
      from,
      to,
      table: { header, rows, alignments }
    });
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
          addLineClasses(node.from, node.to, LIVE_PREVIEW_CLASSES.quote);
          return undefined;
        case 'QuoteMark':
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
          planFencedCode(node);
          return false;
        case 'CodeBlock':
          addLineClasses(node.from, node.to, LIVE_PREVIEW_CLASSES.codeBlock);
          return false;
        case 'Table':
          planTable(node);
          return false;
        case 'HTMLBlock':
        case 'HTMLTag':
        case 'CommentBlock':
          // Raw HTML is never rendered; it stays visible as source text.
          return false;
        default:
          return undefined;
      }
    }
  });
  planWikilinks(items, doc.toString(), selection, resolveLink);
  return items;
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
