import type { Mark, Node as ProseMirrorNode } from '@tiptap/pm/model';
import { findMatches, foldText } from '../editor/find-matches';
import type { FoldedText, MatchRange } from '../editor/find-matches';
import { parseImageAlt } from '../editor/image-size';
import {
  BLOCK_MARKS,
  BLOCK_NODES,
  LINK_STYLES
} from './extensions/block-schema';
import { tableModelOf } from './extensions/table-node';

/**
 * What find in note searches in the block editor, and where each match is.
 * The Live editor searched the note's Markdown; the block editor never shows
 * Markdown syntax, so it searches what it shows (text, wiki-link chips,
 * table cells, image alt text) plus the URL of each link, which it reveals
 * next to the link while that match is active (like Live revealed the
 * hidden `](url)`). Matching itself is Live's: literal, case- and
 * accent-insensitive (`find-matches.ts`).
 *
 * The searched text is the segments joined by line breaks, so a match never
 * spans two segments; matches are offsets in it (sorted, never
 * overlapping), so Live's navigation math (`find-navigation.ts`) applies.
 */

export const FIND_SEGMENT_KINDS = {
  /** Editable text: every character is one document position. */
  text: 'text',
  /** A chip or an image: the match selects and tints the node. */
  atom: 'atom',
  /** A table cell (`row` 0 is the header). */
  cell: 'cell',
  /** A link's URL, shown after the link text while its match is active. */
  linkUrl: 'linkUrl'
} as const;

export type FindSegmentKind =
  (typeof FIND_SEGMENT_KINDS)[keyof typeof FIND_SEGMENT_KINDS];

export interface FindSegment {
  kind: FindSegmentKind;
  /** Offsets of the segment in the searched text. */
  start: number;
  end: number;
  /** Document range the segment belongs to (text: one position per character). */
  from: number;
  to: number;
  /** Table cell coordinates (`cell` only). */
  row?: number;
  column?: number;
}

export interface FindIndex {
  readonly text: string;
  readonly segments: ReadonlyArray<FindSegment>;
  readonly folded: FoldedText;
}

/** Where a match is in the document. */
export interface FindTarget {
  segment: FindSegment;
  /** Document range to select and scroll to. */
  from: number;
  to: number;
  /** Offsets of the match inside the segment's own text. */
  offset: number;
  length: number;
}

function linkOf(node: ProseMirrorNode): Mark | null {
  return node.marks.find(mark => mark.type.name === BLOCK_MARKS.link) ?? null;
}

/** Whether a link's URL is hidden (written `[text](url)`, not shown as text). */
function isHiddenUrl(mark: Mark, text: string): boolean {
  const href: unknown = mark.attrs.href;
  const style: unknown = mark.attrs.markdownStyle;
  return (
    typeof href === 'string' &&
    href !== '' &&
    href !== text &&
    style !== LINK_STYLES.autolink &&
    style !== LINK_STYLES.bare
  );
}

class IndexBuilder {
  private text = '';
  readonly segments: FindSegment[] = [];

  /** Appends a segment (a line break separates it from the previous one). */
  push(
    kind: FindSegmentKind,
    content: string,
    from: number,
    to: number,
    cell?: { row: number; column: number }
  ): void {
    if (content === '') {
      return;
    }
    if (this.text !== '') {
      this.text += '\n';
    }
    const start = this.text.length;
    this.text += content;
    this.segments.push({
      kind,
      start,
      end: this.text.length,
      from,
      to,
      ...cell
    });
  }

  /** Extends the last text segment when `from` continues it. */
  pushText(content: string, from: number): void {
    const last = this.segments[this.segments.length - 1];
    if (last?.kind === FIND_SEGMENT_KINDS.text && last.to === from) {
      this.text += content;
      last.end = this.text.length;
      last.to = from + content.length;
      return;
    }
    this.push(FIND_SEGMENT_KINDS.text, content, from, from + content.length);
  }

  build(): FindIndex {
    return {
      text: this.text,
      segments: this.segments,
      folded: foldText(this.text)
    };
  }
}

function indexTextblock(
  builder: IndexBuilder,
  block: ProseMirrorNode,
  position: number
): void {
  const start = position + 1;
  let link: { mark: Mark; from: number; to: number; text: string } | null =
    null;
  const closeLink = () => {
    if (link && isHiddenUrl(link.mark, link.text)) {
      builder.push(
        FIND_SEGMENT_KINDS.linkUrl,
        String(link.mark.attrs.href),
        link.from,
        link.to
      );
    }
    link = null;
  };
  block.forEach((child, offset) => {
    const from = start + offset;
    const childLink = linkOf(child);
    if (!childLink || !link || !childLink.eq(link.mark) || link.to !== from) {
      closeLink();
    }
    if (childLink) {
      link ??= { mark: childLink, from, to: from, text: '' };
      link.to = from + child.nodeSize;
      link.text += child.text ?? '';
    }
    if (child.isText) {
      builder.pushText(child.text ?? '', from);
      return;
    }
    if (child.type.name === BLOCK_NODES.wikilink) {
      const target = String(child.attrs.target ?? '');
      const alias: unknown = child.attrs.alias;
      builder.push(FIND_SEGMENT_KINDS.atom, target, from, from + 1);
      if (typeof alias === 'string') {
        builder.push(FIND_SEGMENT_KINDS.atom, alias, from, from + 1);
      }
    } else if (child.type.name === BLOCK_NODES.image) {
      const alt = parseImageAlt(String(child.attrs.alt ?? '')).text;
      builder.push(FIND_SEGMENT_KINDS.atom, alt, from, from + 1);
    }
  });
  closeLink();
}

/** The find index of a document. */
export function buildFindIndex(doc: ProseMirrorNode): FindIndex {
  const builder = new IndexBuilder();
  doc.descendants((node, position) => {
    if (node.isTextblock) {
      indexTextblock(builder, node, position);
      return false;
    }
    if (node.type.name === BLOCK_NODES.table) {
      const table = tableModelOf(node);
      [table.header, ...table.rows].forEach((cells, row) => {
        cells.forEach((cell, column) => {
          builder.push(
            FIND_SEGMENT_KINDS.cell,
            cell,
            position,
            position + node.nodeSize,
            { row, column }
          );
        });
      });
      return false;
    }
    return !node.isAtom;
  });
  return builder.build();
}

/** Every match of `query` in the index (empty query: none). */
export function findIndexMatches(
  index: FindIndex,
  query: string
): MatchRange[] {
  return findMatches(index.folded, query).filter(match => {
    const segment = segmentAt(index, match.from);
    return segment !== null && match.to <= segment.end;
  });
}

/** The segment holding searched-text offset `offset`. */
function segmentAt(index: FindIndex, offset: number): FindSegment | null {
  const { segments } = index;
  let low = 0;
  let high = segments.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const segment = segments[middle];
    if (offset < segment.start) {
      high = middle - 1;
    } else if (offset >= segment.end) {
      low = middle + 1;
    } else {
      return segment;
    }
  }
  return null;
}

/** Where `match` is in the document. */
export function findTargetOf(
  index: FindIndex,
  match: MatchRange
): FindTarget | null {
  const segment = segmentAt(index, match.from);
  if (!segment) {
    return null;
  }
  const offset = match.from - segment.start;
  const length = match.to - match.from;
  if (segment.kind === FIND_SEGMENT_KINDS.text) {
    return {
      segment,
      from: segment.from + offset,
      to: segment.from + offset + length,
      offset,
      length
    };
  }
  return { segment, from: segment.from, to: segment.to, offset, length };
}

/**
 * The searched-text offset of document position `position` (a caret): in
 * text, the character it stands before; elsewhere, the next segment.
 */
export function findOffsetOf(index: FindIndex, position: number): number {
  for (const segment of index.segments) {
    if (segment.kind === FIND_SEGMENT_KINDS.linkUrl) {
      continue;
    }
    if (segment.kind === FIND_SEGMENT_KINDS.text) {
      if (position <= segment.to && position >= segment.from) {
        return segment.start + position - segment.from;
      }
      if (segment.from > position) {
        return segment.start;
      }
    } else if (segment.to > position) {
      return segment.start;
    }
  }
  return index.text.length;
}
