import { describe, expect, it } from 'vitest';
import {
  LAYOUT_ENTRY_TYPES,
  createBlockSourceMap,
  layoutBlocks
} from './block-source-map';
import { segmentMarkdown } from './markdown-segmenter';
import {
  loadNote,
  plainBlock,
  plainSerializer,
  plainSpacer,
  recreateNodes,
  writeNote
} from './plain-block-nodes';
import type { PlainBlockNode } from './plain-block-nodes';
import { createRandom, randomMarkdown } from './random-markdown';

function layoutTypes(source: string): string[] {
  return layoutBlocks(segmentMarkdown(source)).map(entry =>
    entry.type === LAYOUT_ENTRY_TYPES.block ? entry.block.source : '·'
  );
}

function hasUniformLineEndings(source: string): boolean {
  const breaks = source.split('\n').length - 1;
  const crlf = source.split('\r\n').length - 1;
  return crlf === 0 || crlf === breaks;
}

function blockSources(source: string): string[] {
  return segmentMarkdown(source).blocks.map(block => block.source);
}

/** `nodes` with the node at `position` replaced (an edit). */
function replaceAt(
  nodes: ReadonlyArray<PlainBlockNode>,
  position: number,
  ...inserted: PlainBlockNode[]
): PlainBlockNode[] {
  return [
    ...nodes.slice(0, position),
    ...inserted,
    ...nodes.slice(position + 1)
  ];
}

describe('layoutBlocks', () => {
  it('adds a spacer for every blank line beyond the usual one', () => {
    expect(layoutTypes('a\n\nb')).toEqual(['a', 'b']);
    expect(layoutTypes('a\nb\n\n\n\n# c')).toEqual(['a\nb', '·', '·', '# c']);
    expect(layoutTypes('# a\n- b')).toEqual(['# a', '- b']);
  });

  it('shows leading and trailing blank lines as spacers', () => {
    expect(layoutTypes('\n\na\n')).toEqual(['·', '·', 'a']);
    expect(layoutTypes('a')).toEqual(['a']);
    expect(layoutTypes('a\n\n\n')).toEqual(['a', '·', '·']);
  });

  it('gives a note without blocks one spacer per line, at least one', () => {
    expect(layoutTypes('')).toEqual(['·']);
    expect(layoutTypes('\n')).toEqual(['·']);
    expect(layoutTypes('\n \n\t\n')).toEqual(['·', '·', '·']);
  });
});

describe('createBlockSourceMap', () => {
  it('needs one node per layout entry', () => {
    const segmented = segmentMarkdown('a\n\n\nb');
    expect(() => createBlockSourceMap(segmented, [plainBlock('a')])).toThrow(
      RangeError
    );
  });

  it('cannot tell apart blocks that share one node object', () => {
    const segmented = segmentMarkdown('Same\n\nSame');
    const shared = plainBlock('Same');
    const sourceMap = createBlockSourceMap(segmented, [shared, shared]);
    expect(sourceMap.indexOf(shared)).toBeUndefined();
    const serializer = plainSerializer();
    expect(
      writeNote(
        { ...loadNote('Same\n\nSame'), sourceMap },
        [shared, shared],
        serializer
      )
    ).toBe('Same\n\nSame');
    expect(serializer.rendered).toEqual([]);
  });
});

describe('serializeBlocks — untouched and moved blocks', () => {
  const source = '# Title\n* star list\n\n\n\nParagraph  \n\n| a |\n|---|\n';

  it('writes an untouched note back byte for byte without rendering', () => {
    const note = loadNote(source);
    const serializer = plainSerializer();
    expect(writeNote(note, note.nodes, serializer)).toBe(source);
    expect(serializer.rendered).toEqual([]);
  });

  it('reuses the source of new node objects with the same content', () => {
    const note = loadNote(source);
    const serializer = plainSerializer();
    expect(writeNote(note, recreateNodes(note.nodes), serializer)).toBe(source);
    expect(serializer.rendered).toEqual([]);
  });

  it('keeps every separator when all blocks are rendered identically', () => {
    const note = loadNote(source);
    const serializer = plainSerializer({ isSameBlockEnabled: false });
    expect(writeNote(note, recreateNodes(note.nodes), serializer)).toBe(source);
    expect(serializer.rendered).toHaveLength(note.segmented.blocks.length);
  });

  it('moves blocks without rendering them', () => {
    const note = loadNote('# One\n\nTwo *two*\n\n- three\n');
    const [one, two, three] = note.nodes;
    const serializer = plainSerializer();
    const written = writeNote(note, [three, one, two], serializer);
    expect(written).toBe('- three\n\n# One\n\nTwo *two*\n');
    expect(serializer.rendered).toEqual([]);
  });
});

describe('serializeBlocks — edits', () => {
  it('renders only the edited block and keeps the rest byte for byte', () => {
    const source = '* a\n* b\n\n\n_em_ text\n\n1) x\n2) y\n';
    const note = loadNote(source);
    const edited = plainBlock('*em* text, edited');
    const serializer = plainSerializer();
    const written = writeNote(
      note,
      replaceAt(note.nodes, note.blockPositions[1], edited),
      serializer
    );
    expect(written).toBe('* a\n* b\n\n\n*em* text, edited\n\n1) x\n2) y\n');
    expect(serializer.rendered).toEqual([edited]);
  });

  it('keeps a tight separator when the blocks stay apart', () => {
    const note = loadNote('# Title\nParagraph\n');
    const written = writeNote(
      note,
      replaceAt(note.nodes, 0, plainBlock('## New title'))
    );
    expect(written).toBe('## New title\nParagraph\n');
  });

  it('adds a blank line when a tight separator would merge the blocks', () => {
    const note = loadNote('# Title\n    indented code\n');
    const written = writeNote(
      note,
      replaceAt(note.nodes, 0, plainBlock('Now a paragraph'))
    );
    expect(written).toBe('Now a paragraph\n\n    indented code\n');
    expect(blockSources(written)).toEqual([
      'Now a paragraph',
      '    indented code'
    ]);
  });

  it('writes rendered blocks with the note line ending', () => {
    const note = loadNote('a\r\n\r\nb\r\n');
    const written = writeNote(
      note,
      replaceAt(note.nodes, 1, plainBlock('B1\nB2\n'))
    );
    expect(written).toBe('a\r\n\r\nB1\r\nB2\r\n');
  });

  it('separates inserted blocks with a blank line', () => {
    const note = loadNote('# A\nB\n');
    const [a, b] = note.nodes;
    const written = writeNote(note, [a, plainBlock('New'), b]);
    expect(written).toBe('# A\n\nNew\n\nB\n');
  });

  it('joins the neighbours of a deleted block with a blank line', () => {
    const note = loadNote('A\n\n\n\nB\n\nC\n');
    const nodes = note.nodes.filter(
      node => node !== note.nodes[note.blockPositions[1]]
    );
    expect(writeNote(note, nodes)).toBe('A\n\n\n\nC\n');
  });

  it('drops blank lines around rendered Markdown', () => {
    const note = loadNote('A\n\nB\n');
    const written = writeNote(
      note,
      replaceAt(note.nodes, 1, plainBlock('\n\n  B edited\n\n'))
    );
    expect(written).toBe('A\n\n  B edited\n');
  });

  it('treats a node that renders to nothing as a blank line', () => {
    const note = loadNote('A\n\nB\n');
    const written = writeNote(note, replaceAt(note.nodes, 1, plainBlock(' ')));
    expect(written).toBe('A\n\n');
  });

  it('matches edited runs by content when blocks were added', () => {
    const note = loadNote('# A\nB\n\nC\n');
    const [a, b, c] = recreateNodes(note.nodes);
    const serializer = plainSerializer();
    const written = writeNote(note, [a, b, plainBlock('New'), c], serializer);
    expect(written).toBe('# A\nB\n\nNew\n\nC\n');
    expect(serializer.rendered.map(node => node.markdown)).toEqual(['New']);
  });
});

describe('serializeBlocks — blank lines (spacers)', () => {
  const source = '\nA\n \t\n\nB\n\n';

  it('keeps whitespace-only lines while the spacer count is unchanged', () => {
    const note = loadNote(source);
    expect(note.nodes.map(node => node.isSpacer)).toEqual([
      true,
      false,
      true,
      false,
      true
    ]);
    expect(writeNote(note, recreateNodes(note.nodes))).toBe(source);
  });

  it('writes added and removed blank lines in the note line ending', () => {
    const note = loadNote(source);
    const [lead, a, middle, b, tail] = note.nodes;
    expect(writeNote(note, [a, middle, plainSpacer(), b, tail])).toBe(
      'A\n\n\n\nB\n\n'
    );
    expect(writeNote(note, [lead, a, b])).toBe('\nA\n\nB\n');
    expect(writeNote(note, [lead, a, middle, b, tail, plainSpacer()])).toBe(
      '\nA\n \t\n\nB\n\n\n'
    );
  });

  it('round-trips the blank lines it writes', () => {
    const note = loadNote('A\n\nB');
    const [a, b] = note.nodes;
    const written = writeNote(note, [
      plainSpacer(),
      a,
      plainSpacer(),
      plainSpacer(),
      b,
      plainSpacer()
    ]);
    expect(written).toBe('\nA\n\n\n\nB\n\n');
    expect(loadNote(written).nodes.map(node => node.isSpacer)).toEqual([
      true,
      false,
      true,
      true,
      false,
      true
    ]);
  });
});

describe('serializeBlocks — empty notes', () => {
  it('keeps an empty note empty and writes typed text as is', () => {
    const note = loadNote('');
    expect(writeNote(note, note.nodes)).toBe('');
    expect(writeNote(note, [plainBlock('hello')])).toBe('hello');
  });

  it('writes empty lines of an empty note stably', () => {
    const note = loadNote('');
    const written = writeNote(note, [plainSpacer(), plainSpacer()]);
    expect(written).toBe('\n\n');
    expect(loadNote(written).nodes).toHaveLength(2);
    expect(writeNote(loadNote('\n'), loadNote('\n').nodes)).toBe('\n');
  });

  it('writes nothing when every block was deleted', () => {
    const note = loadNote('# A\n\nB\n');
    expect(writeNote(note, [plainSpacer()])).toBe('');
  });
});

describe('serializeBlocks — generated notes', () => {
  it('round-trips and edits 300 random notes block by block', () => {
    const random = createRandom(42);
    for (let run = 0; run < 300; run += 1) {
      const source = randomMarkdown(random);
      const note = loadNote(source);
      expect(writeNote(note, note.nodes)).toBe(source);
      // Rendered blocks use the dominant line ending, so rendering every
      // block reproduces only notes whose line breaks are all alike (with
      // mixed breaks even the parse can change: lezer reads a CRLF table as
      // a paragraph).
      if (hasUniformLineEndings(source)) {
        expect(
          writeNote(
            note,
            recreateNodes(note.nodes),
            plainSerializer({ isSameBlockEnabled: false })
          )
        ).toBe(source);
      }
      if (note.blockPositions.length === 0) {
        continue;
      }
      const index = Math.floor(random() * note.blockPositions.length);
      const edited = plainBlock('Edited block');
      const serializer = plainSerializer();
      const written = writeNote(
        note,
        replaceAt(note.nodes, note.blockPositions[index], edited),
        serializer
      );
      expect(serializer.rendered).toEqual([edited]);
      const expected = note.segmented.blocks.map(block => block.source);
      expected[index] = 'Edited block';
      expect(blockSources(written)).toEqual(expected);
    }
  });
});
