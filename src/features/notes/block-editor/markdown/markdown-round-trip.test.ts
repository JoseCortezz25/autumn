import { describe, expect, it } from 'vitest';
import { countLineBreaks } from './line-endings';
import {
  BLOCK_FEATURES,
  BLOCK_KINDS,
  segmentMarkdown
} from './markdown-segmenter';
import { markdownFixtures } from './markdown-fixtures';
import {
  loadNote,
  plainBlock,
  plainSerializer,
  recreateNodes,
  writeNote
} from './plain-block-nodes';

/**
 * Golden corpus: every fixture (and its CRLF twin) must come back byte for
 * byte when nothing was edited, and editing one block must leave every other
 * block untouched.
 */

const FIXTURES = markdownFixtures();

const CORPUS: Array<[string, string]> = FIXTURES.flatMap(
  ([name, source]): Array<[string, string]> => [
    [name, source],
    [`${name} (CRLF)`, source.replace(/\n/g, '\r\n')]
  ]
);

const EDITED = 'Edited block';

describe('round-trip corpus', () => {
  it('has fixtures', () => {
    expect(FIXTURES.length).toBeGreaterThanOrEqual(18);
  });

  it.each(CORPUS)('writes an untouched note back as is: %s', (_, source) => {
    const note = loadNote(source);
    const serializer = plainSerializer();
    expect(writeNote(note, note.nodes, serializer)).toBe(source);
    expect(serializer.rendered).toEqual([]);
  });

  it.each(CORPUS)(
    'reuses the source of unchanged content in new nodes: %s',
    (_, source) => {
      const note = loadNote(source);
      const serializer = plainSerializer();
      expect(writeNote(note, recreateNodes(note.nodes), serializer)).toBe(
        source
      );
      expect(serializer.rendered).toEqual([]);
    }
  );

  it.each(CORPUS)(
    'keeps every separator when each block renders to its source: %s',
    (_, source) => {
      const note = loadNote(source);
      const serializer = plainSerializer({ isSameBlockEnabled: false });
      expect(writeNote(note, recreateNodes(note.nodes), serializer)).toBe(
        source
      );
    }
  );

  it.each(CORPUS)(
    'rewrites only the edited block, for every block: %s',
    (_, source) => {
      const note = loadNote(source);
      const { blocks, separators, lineEnding } = note.segmented;
      blocks.forEach((block, index) => {
        const edited = plainBlock(EDITED);
        const nodes = [...note.nodes];
        nodes[note.blockPositions[index]] = edited;
        const serializer = plainSerializer();
        const written = writeNote(note, nodes, serializer);

        expect(serializer.rendered).toEqual([edited]);
        const expected = blocks.map(other => other.source);
        expected[index] = EDITED;
        expect(segmentMarkdown(written).blocks.map(b => b.source)).toEqual(
          expected
        );
        // With blank lines around it (or when it stays apart from its
        // neighbours anyway), the edit is a plain substring replacement.
        const before = separators[index - 1];
        const after = separators[index];
        const isLoose = (separator: string | undefined) =>
          separator === undefined || countLineBreaks(separator) > 1;
        const exact = `${source.slice(0, block.from)}${EDITED}${source.slice(block.to)}`;
        if (isLoose(before) && isLoose(after)) {
          expect(written).toBe(exact);
        } else if (written !== exact) {
          // Only a tight separator next to the edit may become a blank line.
          expect(written.length - exact.length).toBeLessThanOrEqual(
            2 * lineEnding.length
          );
        }
      });
    }
  );
});

describe('round-trip corpus coverage', () => {
  const blocks = FIXTURES.flatMap(
    ([, source]) => segmentMarkdown(source).blocks
  );

  it('contains every block kind the segmenter knows', () => {
    const kinds = new Set(blocks.map(block => block.kind));
    const expected = Object.values(BLOCK_KINDS).filter(
      kind => kind !== BLOCK_KINDS.unknown
    );
    expect(expected.filter(kind => !kinds.has(kind))).toEqual([]);
  });

  it('contains every block feature the segmenter knows', () => {
    const features = new Set(blocks.flatMap(block => block.features));
    expect(
      Object.values(BLOCK_FEATURES).filter(feature => !features.has(feature))
    ).toEqual([]);
  });
});
