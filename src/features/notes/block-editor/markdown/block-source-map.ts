import { countLineBreaks, withLineEnding } from './line-endings';
import type { LineEnding } from './line-endings';
import { joinSegments, segmentMarkdown } from './markdown-segmenter';
import type { MarkdownBlock, SegmentedMarkdown } from './markdown-segmenter';

/**
 * Lossless Markdown for the block editor: which editor node came from which
 * source block, and how to write the note back so that only edited blocks
 * change.
 *
 * Design (see `docs/block-editor/parity.md`, "Losslessness design"):
 * - Every source block becomes exactly one top-level editor node. The map
 *   remembers each of those node objects by identity (a `WeakMap`), so it
 *   needs no node attribute and works with immutable trees: ProseMirror
 *   reuses the node objects of untouched blocks in every new document, also
 *   after undo/redo and when a whole block is dragged, so an untouched block
 *   is still the same object and is written back from its source, byte for
 *   byte. An edited block is a new object and is rendered again.
 * - Extra blank lines are editor nodes too ("spacers", empty paragraphs):
 *   one per blank line beyond the single blank line that normally separates
 *   two blocks, so the editor shows the blank lines the note has.
 * - Separators, leading and trailing text are reused verbatim while the
 *   blocks around them are the original neighbours with the same number of
 *   spacers; otherwise they are written in the note's line ending.
 */

export const LAYOUT_ENTRY_TYPES = {
  block: 'block',
  spacer: 'spacer'
} as const;

/** One top-level editor node to create for a segmented note, in order. */
export type BlockLayoutEntry =
  | {
      type: typeof LAYOUT_ENTRY_TYPES.block;
      index: number;
      block: MarkdownBlock;
    }
  | { type: typeof LAYOUT_ENTRY_TYPES.spacer };

const SPACER: BlockLayoutEntry = { type: LAYOUT_ENTRY_TYPES.spacer };

/** Blank-line spacers shown before the first block. */
function leadingSpacerCount(leading: string): number {
  return countLineBreaks(leading);
}

/** Spacers between two blocks: blank lines beyond the usual single one. */
function separatorSpacerCount(separator: string): number {
  return Math.max(0, countLineBreaks(separator) - 2);
}

/** Spacers after the last block: the final line break shows nothing. */
function trailingSpacerCount(trailing: string): number {
  return Math.max(0, countLineBreaks(trailing) - 1);
}

/** A note without blocks shows one empty node per line (at least one). */
function emptyNoteSpacerCount(text: string): number {
  return Math.max(1, countLineBreaks(text));
}

function spacers(count: number): BlockLayoutEntry[] {
  return Array.from({ length: count }, () => SPACER);
}

/** The editor nodes to create for `segmented`: blocks and blank-line spacers. */
export function layoutBlocks(segmented: SegmentedMarkdown): BlockLayoutEntry[] {
  const { blocks, separators } = segmented;
  if (blocks.length === 0) {
    return spacers(emptyNoteSpacerCount(segmented.trailing));
  }
  const entries: BlockLayoutEntry[] = spacers(
    leadingSpacerCount(segmented.leading)
  );
  blocks.forEach((block, index) => {
    entries.push({ type: LAYOUT_ENTRY_TYPES.block, index, block });
    entries.push(
      ...spacers(
        index < separators.length
          ? separatorSpacerCount(separators[index])
          : trailingSpacerCount(segmented.trailing)
      )
    );
  });
  return entries;
}

export interface BlockSourceMap<TNode extends object> {
  readonly segmented: SegmentedMarkdown;
  /** The node created for each source block, by block index. */
  readonly originals: ReadonlyArray<TNode>;
  /** Block index of a node object created from the source, if any. */
  indexOf(node: TNode): number | undefined;
  /**
   * The source of a node object created for a block anywhere in the note
   * (a block moved into or out of a column keeps its Markdown), if known.
   */
  sourceOf?(node: TNode): string | undefined;
}

/**
 * Remembers the nodes created for `segmented`. `nodes` are the top-level
 * nodes of the freshly loaded document, one per `layoutBlocks` entry and in
 * the same order (read them from the editor after it loaded the document,
 * so plugins that rewrite nodes on load are taken into account).
 */
export function createBlockSourceMap<TNode extends object>(
  segmented: SegmentedMarkdown,
  nodes: ReadonlyArray<TNode>
): BlockSourceMap<TNode> {
  const layout = layoutBlocks(segmented);
  if (layout.length !== nodes.length) {
    throw new RangeError(
      `Expected ${layout.length} top-level nodes, got ${nodes.length}.`
    );
  }
  const indexes = new WeakMap<TNode, number>();
  // A node object registered for two blocks cannot tell them apart.
  const shared = new WeakSet<TNode>();
  const originals: TNode[] = [];
  layout.forEach((entry, position) => {
    if (entry.type !== LAYOUT_ENTRY_TYPES.block) {
      return;
    }
    const node = nodes[position];
    if (indexes.has(node)) {
      shared.add(node);
    }
    indexes.set(node, entry.index);
    originals.push(node);
  });
  return {
    segmented,
    originals,
    indexOf: node => (shared.has(node) ? undefined : indexes.get(node))
  };
}

/**
 * The source map of content that has no source yet (a new column): every
 * block in it is written anew in `lineEnding`, except blocks `sourceOf`
 * knows (moved there from elsewhere in the note).
 */
export function emptySourceMap<TNode extends object>(
  lineEnding: LineEnding,
  sourceOf?: (node: TNode) => string | undefined
): BlockSourceMap<TNode> {
  return {
    segmented: {
      leading: '',
      blocks: [],
      separators: [],
      trailing: '',
      lineEnding
    },
    originals: [],
    indexOf: () => undefined,
    ...(sourceOf ? { sourceOf } : {})
  };
}

export interface SerializeBlocksOptions<TNode> {
  /** Whether `node` is a blank-line spacer (an empty paragraph). */
  isSpacer: (node: TNode) => boolean;
  /** Markdown for a node whose source cannot be reused (new or edited). */
  renderBlock: (node: TNode) => string;
  /**
   * Whether `node`, which took the place of a source block, has the same
   * content as the node first created for it (ProseMirror: `node.eq`). Its
   * source is then reused, e.g. after typing a character and deleting it.
   */
  isSameBlock?: (node: TNode, original: TNode) => boolean;
  /**
   * Writes a node that builds its Markdown from parts kept elsewhere (a
   * column layout: its fences as written, its blocks against their own
   * source maps). `index` is the source block the node stands in for (its
   * own block when untouched), if any. The text is used as it is: no
   * trimming, no line-ending conversion. `undefined`: written as usual.
   */
  renderComposite?: (
    node: TNode,
    index: number | undefined
  ) => CompositeBlock | undefined;
}

/** A node written from parts, and where its child blocks landed in the text. */
export interface CompositeBlock {
  text: string;
  /** Per container (a column), its written blocks; offsets in `text`. */
  children: ReadonlyArray<ReadonlyArray<WrittenBlock>>;
}

/** A content node of the current document and how it is written. */
interface OutputBlock<TNode> {
  node: TNode;
  /** Index of the node in the serialized `nodes`. */
  position: number;
  /** Block index of the node object itself (an untouched block). */
  identity: number | undefined;
  /** Source block this node stands in for, when the order is unchanged. */
  slot: number | undefined;
  text: string;
  /** Written from its source, byte for byte. */
  isVerbatim: boolean;
  /** Where the blocks of a composite node landed (offsets in `text`). */
  children: ReadonlyArray<ReadonlyArray<WrittenBlock>> | undefined;
  spacersAfter: number;
}

/**
 * Gives each node that sits where source blocks were edited the index of
 * the block it replaces: one-to-one when the run of new nodes is as long as
 * the run of replaced blocks, otherwise only the leading and trailing nodes
 * that `isSameBlock` matches.
 */
function assignSlots<TNode extends object>(
  run: OutputBlock<TNode>[],
  before: number,
  after: number,
  sourceMap: BlockSourceMap<TNode>,
  isSameBlock: SerializeBlocksOptions<TNode>['isSameBlock']
): void {
  const replaced = after - before - 1;
  if (run.length === 0 || replaced <= 0) {
    return;
  }
  if (
    run.length === replaced &&
    run.every(item => item.identity === undefined)
  ) {
    run.forEach((item, offset) => {
      item.slot = before + 1 + offset;
    });
    return;
  }
  if (!isSameBlock) {
    return;
  }
  let head = 0;
  while (
    head < run.length &&
    head < replaced &&
    run[head].identity === undefined &&
    isSameBlock(run[head].node, sourceMap.originals[before + 1 + head])
  ) {
    run[head].slot = before + 1 + head;
    head += 1;
  }
  for (
    let tail = 0;
    tail < run.length - head &&
    tail < replaced - head &&
    run[run.length - 1 - tail].identity === undefined &&
    isSameBlock(
      run[run.length - 1 - tail].node,
      sourceMap.originals[after - 1 - tail]
    );
    tail += 1
  ) {
    run[run.length - 1 - tail].slot = after - 1 - tail;
  }
}

/** Rendered Markdown without blank lines around it. */
function trimBlankLines(text: string): string {
  return text.replace(/^(?:[ \t]*\r?\n)+/, '').replace(/(?:\r?\n[ \t]*)+$/, '');
}

/**
 * Whether `left` and `right` stay two separate blocks when joined by a
 * single line break (a paragraph followed by `===` would become a heading).
 */
function staysApart(left: string, separator: string, right: string): boolean {
  const { blocks } = segmentMarkdown(`${left}${separator}${right}`);
  return (
    blocks.length === 2 &&
    blocks[0].source === left &&
    blocks[1].source === right
  );
}

/** Where one written node landed in the serialized Markdown. */
export interface WrittenBlock {
  /** Index of the node in the serialized `nodes`. */
  position: number;
  /** Offset of the block's first character. */
  from: number;
  /** Offset just after the block's last character. */
  to: number;
  /**
   * For a column layout: the blocks of each column (`position` is the
   * block's index in its column), in the same offsets.
   */
  children?: ReadonlyArray<ReadonlyArray<WrittenBlock>>;
}

/** `blocks` moved by `delta` characters. */
function shiftWritten(
  blocks: ReadonlyArray<WrittenBlock>,
  delta: number
): WrittenBlock[] {
  return blocks.map(block => ({
    ...block,
    from: block.from + delta,
    to: block.to + delta,
    ...(block.children
      ? { children: block.children.map(list => shiftWritten(list, delta)) }
      : {})
  }));
}

export interface SerializedBlocks {
  markdown: string;
  /**
   * Every node written as text, in document order. Spacers and nodes that
   * render to nothing are blank lines and are not listed.
   */
  written: WrittenBlock[];
}

/**
 * Writes the document back as Markdown. Untouched blocks, and the text
 * between untouched neighbours, are reused byte for byte; only new or
 * edited blocks are rendered.
 */
export function serializeBlocks<TNode extends object>(
  nodes: ReadonlyArray<TNode>,
  sourceMap: BlockSourceMap<TNode>,
  options: SerializeBlocksOptions<TNode>
): string {
  return serializeBlocksDetailed(nodes, sourceMap, options).markdown;
}

/** `serializeBlocks`, plus where each written node is in the output. */
export function serializeBlocksDetailed<TNode extends object>(
  nodes: ReadonlyArray<TNode>,
  sourceMap: BlockSourceMap<TNode>,
  options: SerializeBlocksOptions<TNode>
): SerializedBlocks {
  const { segmented } = sourceMap;
  const { blocks, separators, lineEnding } = segmented;
  const original = segmented.blocks.length > 0;

  let leadingSpacers = 0;
  let items: OutputBlock<TNode>[] = [];
  nodes.forEach((node, position) => {
    if (options.isSpacer(node)) {
      if (items.length === 0) {
        leadingSpacers += 1;
      } else {
        items[items.length - 1].spacersAfter += 1;
      }
      return;
    }
    items.push({
      node,
      position,
      identity: sourceMap.indexOf(node),
      slot: undefined,
      text: '',
      isVerbatim: false,
      children: undefined,
      spacersAfter: 0
    });
  });

  // Untouched blocks still in source order anchor the alignment.
  let anchor = -1;
  let runStart = 0;
  items.forEach((item, position) => {
    if (item.identity === undefined || item.identity <= anchor) {
      return;
    }
    assignSlots(
      items.slice(runStart, position),
      anchor,
      item.identity,
      sourceMap,
      options.isSameBlock
    );
    item.slot = item.identity;
    anchor = item.identity;
    runStart = position + 1;
  });
  assignSlots(
    items.slice(runStart),
    anchor,
    blocks.length,
    sourceMap,
    options.isSameBlock
  );

  for (const item of items) {
    const reused =
      item.identity ??
      (item.slot !== undefined &&
      options.isSameBlock?.(item.node, sourceMap.originals[item.slot])
        ? item.slot
        : undefined);
    const composite = options.renderComposite?.(item.node, reused ?? item.slot);
    const known =
      composite || reused !== undefined
        ? undefined
        : sourceMap.sourceOf?.(item.node);
    if (composite) {
      item.text = composite.text;
      item.children = composite.children;
      item.isVerbatim =
        reused !== undefined && composite.text === blocks[reused].source;
    } else if (reused !== undefined) {
      item.text = blocks[reused].source;
      item.isVerbatim = true;
    } else if (known !== undefined) {
      // A block moved here from elsewhere in the note (in or out of a
      // column): its Markdown as written.
      item.text = known;
    } else {
      item.text = withLineEnding(
        trimBlankLines(options.renderBlock(item.node)),
        lineEnding
      );
    }
  }

  // A node that renders to nothing is a blank line.
  const written: OutputBlock<TNode>[] = [];
  for (const item of items) {
    if (item.text.trim() !== '') {
      written.push(item);
    } else if (written.length === 0) {
      leadingSpacers += 1 + item.spacersAfter;
    } else {
      written[written.length - 1].spacersAfter += 1 + item.spacersAfter;
    }
  }
  items = written;

  if (items.length === 0) {
    const markdown =
      !original && leadingSpacers === emptyNoteSpacerCount(segmented.trailing)
        ? joinSegments(segmented)
        : leadingSpacers <= 1
          ? ''
          : lineEnding.repeat(leadingSpacers);
    return { markdown, written: [] };
  }

  const parts: string[] = [
    original && leadingSpacers === leadingSpacerCount(segmented.leading)
      ? segmented.leading
      : lineEnding.repeat(leadingSpacers)
  ];
  let length = parts[0].length;
  const ranges: WrittenBlock[] = [];
  items.forEach((item, position) => {
    parts.push(item.text);
    ranges.push({
      position: item.position,
      from: length,
      to: length + item.text.length,
      ...(item.children
        ? { children: item.children.map(list => shiftWritten(list, length)) }
        : {})
    });
    length += item.text.length;
    const next = items[position + 1];
    if (!next) {
      return;
    }
    const previousSlot = item.slot;
    const separator =
      previousSlot !== undefined && next.slot === previousSlot + 1
        ? separators[previousSlot]
        : undefined;
    const isSameSpacing =
      separator !== undefined &&
      separatorSpacerCount(separator) === item.spacersAfter;
    const isSafe =
      separator !== undefined &&
      (countLineBreaks(separator) > 1 ||
        (item.isVerbatim && next.isVerbatim) ||
        staysApart(item.text, separator, next.text));
    const gap =
      separator !== undefined && isSameSpacing && isSafe
        ? separator
        : lineEnding.repeat(2 + item.spacersAfter);
    parts.push(gap);
    length += gap.length;
  });

  const trailingSpacers = items[items.length - 1].spacersAfter;
  if (original && trailingSpacers === trailingSpacerCount(segmented.trailing)) {
    parts.push(segmented.trailing);
  } else if (trailingSpacers > 0) {
    parts.push(lineEnding.repeat(trailingSpacers + 1));
  } else if (original && countLineBreaks(segmented.trailing) > 0) {
    parts.push(lineEnding);
  }
  return { markdown: parts.join(''), written: ranges };
}
