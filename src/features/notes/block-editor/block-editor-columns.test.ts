// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import {
  caretIn,
  destroyTestEditors,
  markdownOf,
  openTestEditor,
  press,
  selectText,
  type,
  withRegeneratedTable
} from './block-editor-test-harness';
import { commitLinkEdit, linkFieldStateOf } from './extensions/link-field';
import {
  BLOCK_UNIT_KINDS,
  DROP_SIDES,
  INSERT_SIDES,
  blockUnitAt,
  caretUnit,
  deleteUnitTransaction,
  dropTargetsFor,
  duplicateUnitTransaction,
  insertBlockNextTo,
  isInColumn,
  layoutPositionOf,
  moveUnitStepTransaction,
  moveUnitTransaction
} from './block-units';
import type { DropTarget } from './block-units';
import { TURN_INTO_KINDS, turnUnitInto } from './block-turn-into';
import { createBlockEditorExtensions } from './extensions/block-editor-extensions';
import { BLOCK_NODES } from './extensions/block-schema';
import { currentSerialization } from './extensions/markdown-sync';
import {
  activeSlash,
  openSlashMenuOnLine,
  slashMenuOptions
} from './extensions/slash-menu';
import {
  createBlockDocument,
  isBlockEditorSafe,
  serializeBlockDocument
} from './markdown/block-document';
import { columnWeights } from './markdown/column-layout';
import { markdownFixtures } from './markdown/markdown-fixtures';
import { BLOCK_KINDS, segmentMarkdown } from './markdown/markdown-segmenter';
import { buildFindIndex } from './find-in-blocks';
import {
  insertBlocksAtCaret,
  insertMarkdownBlocks,
  markdownCaret,
  markdownOffsetAt,
  markdownSlice
} from './block-editor-commands';
import { tocHeadingPosition } from './extensions/table-of-contents-node';
import { noteMessages } from '../messages';

/**
 * Column layouts (Phase 5): Pandoc fenced divs read leniently and written
 * back as they were, every block of a column edited on its own, and the
 * block UX inside and across columns (drag, side drops, the menu, "+",
 * the `/` commands, the line keys), byte for byte on the saved Markdown.
 */

afterEach(destroyTestEditors);

const schema = getSchema(createBlockEditorExtensions());

const TOP = -1;

const TWO = ':::: columns\n::: column\nLeft\n:::\n::: column\nRight\n:::\n::::';

const FIXTURES = markdownFixtures().filter(([name]) =>
  name.startsWith('columns')
);

const CORPUS: Array<[string, string]> = FIXTURES.flatMap(
  ([name, source]): Array<[string, string]> => [
    [name, source],
    [`${name} (CRLF)`, source.replace(/\n/g, '\r\n')]
  ]
);

function undo(editor: Editor): void {
  press(editor, 'z', { isMod: true });
}

/** Position of the unit holding `text`: its innermost list item, its block in a column, else its top-level block. */
function unitOf(editor: Editor, text: string): number {
  caretIn(editor, text, 0);
  const unit = caretUnit(editor.state);
  if (!unit) {
    throw new Error(`No unit holds "${text}"`);
  }
  return unit.position;
}

/** Position of top-level block `index`. */
function blockAt(editor: Editor, index: number): number {
  let position = 0;
  for (let at = 0; at < index; at += 1) {
    position += editor.state.doc.child(at).nodeSize;
  }
  return position;
}

/** Position of the column holding `text`. */
function columnOf(editor: Editor, text: string): number {
  const unit = blockUnitAt(editor.state.doc, unitOf(editor, text));
  if (!unit || !isInColumn(unit)) {
    throw new Error(`No column holds "${text}"`);
  }
  return unit.parentPosition;
}

function drop(editor: Editor, position: number, target: DropTarget): boolean {
  const transaction = moveUnitTransaction(editor.state, position, target);
  if (!transaction) {
    return false;
  }
  editor.view.dispatch(transaction);
  return true;
}

/** Every block of every column of `doc`, with its position. */
function columnChildren(
  doc: ProseMirrorNode
): Array<{ node: ProseMirrorNode; position: number }> {
  const found: Array<{ node: ProseMirrorNode; position: number }> = [];
  doc.descendants((node, position, parent) => {
    if (parent?.type.name === BLOCK_NODES.column) {
      found.push({ node, position });
      return false;
    }
    return node.type.name === BLOCK_NODES.columns ||
      node.type.name === BLOCK_NODES.column
      ? true
      : node.type.name === BLOCK_NODES.doc;
  });
  return found;
}

/** The first text position inside the node at `position`, if any. */
function firstTextIn(doc: ProseMirrorNode, position: number): number | null {
  const node = doc.nodeAt(position);
  if (!node) {
    return null;
  }
  if (node.isTextblock) {
    return position + 1;
  }
  let found: number | null = null;
  node.descendants((child, offset) => {
    if (found !== null) {
      return false;
    }
    if (child.isTextblock) {
      found = position + 1 + offset + 1;
      return false;
    }
    return true;
  });
  return found;
}

const MARKER = '';

describe('reading column layouts', () => {
  it('reads the canonical form and keeps every fence as written', () => {
    const { blocks } = segmentMarkdown(`${TWO}\n`);
    expect(blocks.map(block => block.kind)).toEqual([BLOCK_KINDS.columns]);
    const layout = blocks[0].columns;
    expect(layout?.opener).toBe(':::: columns');
    expect(layout?.closer).toBe('::::');
    expect(layout?.columns.map(column => column.body)).toEqual([
      'Left\n',
      'Right\n'
    ]);
    expect(layout?.columns.map(column => column.head)).toEqual([
      '::: column\n',
      '::: column\n'
    ]);
  });

  it("reads Pandoc's lenient forms and widths", () => {
    const source =
      '::: {.columns}\n\n::::{.column width="40%"}\na\n::::\n\n::: { .column width=60% }\nb\n:::::\n:::\n';
    const { blocks } = segmentMarkdown(source);
    expect(blocks.map(block => block.kind)).toEqual([BLOCK_KINDS.columns]);
    expect(blocks[0].columns?.columns.map(column => column.width)).toEqual([
      '40%',
      '60%'
    ]);
    expect(columnWeights(['40%', null, null])).toEqual([40, 30, 30]);
    expect(columnWeights([null, null])).toEqual([50, 50]);
    expect(columnWeights(['80%', '70%'])).toEqual([80, 70]);
  });

  it('keeps everything that is no valid layout as text', () => {
    const invalid = FIXTURES.find(([name]) => name === 'columns-invalid.md');
    expect(invalid).toBeDefined();
    const { blocks } = segmentMarkdown(invalid?.[1] ?? '');
    expect(blocks.some(block => block.kind === BLOCK_KINDS.columns)).toBe(
      false
    );
    // A layout inside a quote is a quote of text.
    expect(
      segmentMarkdown(
        '> :::: columns\n> ::: column\n> a\n> :::\n> ::: column\n> b\n> :::\n> ::::\n'
      ).blocks.map(block => block.kind)
    ).toEqual([BLOCK_KINDS.blockquote]);
  });

  it('reads the text after a layout again on its own', () => {
    const { blocks } = segmentMarkdown(`${TWO}\nRight after\n`);
    expect(blocks.map(block => block.kind)).toEqual([
      BLOCK_KINDS.columns,
      BLOCK_KINDS.paragraph
    ]);
    expect(blocks[1].source).toBe('Right after');
  });

  it('loads a layout as columns of blocks, with names for assistive technology', () => {
    const editor = openTestEditor(
      ':::: columns\n::: {.column width="25%"}\n# A\n\n- x\n:::\n::: column\nB\n:::\n::::\n'
    );
    const layout = editor.state.doc.child(0);
    expect(layout.type.name).toBe(BLOCK_NODES.columns);
    expect(layout.childCount).toBe(2);
    expect(layout.child(0).attrs.width).toBe('25%');
    expect(layout.child(0).child(0).type.name).toBe(BLOCK_NODES.heading);
    const dom = editor.view.dom.querySelector('.block-editor__columns');
    expect(dom?.getAttribute('role')).toBe('group');
    expect(dom?.getAttribute('aria-label')).toBe('2-column layout');
    const columns = [...(dom?.querySelectorAll('.block-editor__column') ?? [])];
    expect(columns.map(column => column.getAttribute('aria-label'))).toEqual([
      'Column 1 of 2',
      'Column 2 of 2'
    ]);
    expect(columns.map(column => column.getAttribute('role'))).toEqual([
      'group',
      'group'
    ]);
    // `width="25%"`: a quarter; the other column takes the rest.
    expect((columns[0] as HTMLElement).style.flexGrow).toBe('25');
    expect((columns[1] as HTMLElement).style.flexGrow).toBe('75');
  });
});

describe('column layouts round trip', () => {
  it.each(CORPUS)('writes an untouched note back as is: %s', (_, source) => {
    expect(isBlockEditorSafe(source, schema)).toBe(true);
    expect(markdownOf(openTestEditor(source))).toBe(source);
  });

  it.each(CORPUS)(
    'writes new nodes of the same content back as is (every block rendered again): %s',
    (_, source) => {
      const { doc, sourceMap } = createBlockDocument(source, schema);
      const fresh = schema.nodeFromJSON(doc.toJSON());
      expect(serializeBlockDocument(fresh, sourceMap).markdown).toBe(source);
    }
  );

  it.each(CORPUS)(
    'an edit in a column rewrites only that block: %s',
    (_, source) => {
      const probe = openTestEditor(source);
      const children = columnChildren(probe.state.doc);
      let edits = 0;
      children.forEach((_child, index) => {
        const editor = openTestEditor(source);
        const { node, position } = columnChildren(editor.state.doc)[index];
        const text = firstTextIn(editor.state.doc, position);
        // A blank line (spacer) becomes a block of its own when typed in.
        if (text === null || node.content.size === 0) {
          return;
        }
        editor.view.dispatch(
          editor.state.tr.insert(text, editor.schema.text(MARKER))
        );
        const written = markdownOf(editor) ?? '';
        // One typed character: the note is the source plus that character
        // (an edited table is regenerated, P-TBL-09).
        expect(written.replace(MARKER, '')).toBe(
          node.type.name === BLOCK_NODES.table
            ? withRegeneratedTable(source, String(node.attrs.markdown))
            : source
        );
        edits += 1;
      });
      expect(edits > 0 || children.length === 0).toBe(true);
    },
    // Opens the editor once per column child: ~1.5s alone, more than the 5s
    // default when the whole suite runs in parallel.
    15_000
  );

  it.each(CORPUS)(
    'comes back byte for byte after typing and deleting in every column block: %s',
    (_, source) => {
      const editor = openTestEditor(source);
      for (const { position } of columnChildren(editor.state.doc)) {
        const text = firstTextIn(editor.state.doc, position);
        if (text === null) {
          continue;
        }
        editor.view.dispatch(
          editor.state.tr.insert(text, editor.schema.text('X'))
        );
        editor.view.dispatch(editor.state.tr.delete(text, text + 1));
      }
      expect(markdownOf(editor)).toBe(source);
    }
  );

  it('an edit keeps the lenient fences and blank lines of its layout', () => {
    const source =
      'Intro\r\n\r\n::: {.columns}\r\n\r\n:::{.column width="40%"}\r\nOne\r\n\r\n\r\nTwo\r\n:::\r\n\r\n::: column\r\nThree\r\n::::\r\n\r\n:::\r\n';
    const editor = openTestEditor(source);
    caretIn(editor, 'Two', 3);
    type(editor, '!');
    expect(markdownOf(editor)).toBe(source.replace('Two', 'Two!'));
  });

  it('writes a line that would end the column with a backslash', () => {
    const editor = openTestEditor(`${TWO}\n`);
    caretIn(editor, 'Left', 4);
    editor.view.dispatch(
      editor.state.tr.insertText(':::', editor.state.selection.from)
    );
    expect(markdownOf(editor)).toBe(`${TWO}\n`.replace('Left', 'Left:::'));
    editor.view.dispatch(
      editor.state.tr.setSelection(
        TextSelection.create(editor.state.doc, editor.state.selection.from)
      )
    );
    // A paragraph whose line starts with `:::`.
    press(editor, 'Enter');
    type(editor, '::: x');
    const markdown = markdownOf(editor) ?? '';
    expect(markdown).toContain('\n\\::: x\n:::\n');
    expect(isBlockEditorSafe(markdown, schema)).toBe(true);
    expect(segmentMarkdown(markdown).blocks[0].columns?.columns).toHaveLength(
      2
    );
  });
});

describe('units in columns', () => {
  it('are the blocks of each column; a list item stays its own unit', () => {
    const editor = openTestEditor(
      ':::: columns\n::: column\nLeft\n\n- item\n:::\n::: column\nRight\n:::\n::::\n'
    );
    const left = blockUnitAt(editor.state.doc, unitOf(editor, 'Left'));
    expect(left?.kind).toBe(BLOCK_UNIT_KINDS.block);
    expect(left && isInColumn(left)).toBe(true);
    expect(left?.node.textContent).toBe('Left');
    const item = blockUnitAt(editor.state.doc, unitOf(editor, 'item'));
    expect(item?.kind).toBe(BLOCK_UNIT_KINDS.item);
    expect(layoutPositionOf(editor.state.doc, unitOf(editor, 'Right'))).toBe(0);
    // The layout is a top-level unit of its own (deleted as a whole).
    expect(blockUnitAt(editor.state.doc, 0)?.node.type.name).toBe(
      BLOCK_NODES.columns
    );
  });
});

describe('dragging into, out of and across columns', () => {
  it('drops a block beside another: a 2-column layout of both, as written', () => {
    const source = '__First__\n\n* star item\n\nLast\n';
    const editor = openTestEditor(source);
    expect(
      drop(editor, blockAt(editor, 0), {
        container: TOP,
        index: 2,
        side: DROP_SIDES.right
      })
    ).toBe(true);
    expect(markdownOf(editor)).toBe(
      '* star item\n\n:::: columns\n::: column\nLast\n:::\n::: column\n__First__\n:::\n::::\n'
    );
    undo(editor);
    expect(markdownOf(editor)).toBe(source);
    expect(
      drop(editor, blockAt(editor, 2), {
        container: TOP,
        index: 0,
        side: DROP_SIDES.left
      })
    ).toBe(true);
    expect(markdownOf(editor)).toBe(
      ':::: columns\n::: column\nLast\n:::\n::: column\n__First__\n:::\n::::\n\n* star item\n'
    );
  });

  it('adds a column beside a block in a layout, up to five', () => {
    const editor = openTestEditor(`${TWO}\n\nA\n\nB\n\nC\n\nD\n`);
    const add = (text: string, beside: string) =>
      drop(editor, unitOf(editor, text), {
        container: columnOf(editor, beside),
        index: 0,
        side: DROP_SIDES.right
      });
    expect(add('A', 'Right')).toBe(true);
    expect(markdownOf(editor)).toBe(
      ':::: columns\n::: column\nLeft\n:::\n::: column\nRight\n:::\n::: column\nA\n:::\n::::\n\nB\n\nC\n\nD\n'
    );
    expect(add('B', 'A')).toBe(true);
    expect(add('C', 'B')).toBe(true);
    expect(editor.state.doc.child(0).childCount).toBe(5);
    // Five columns: no more side drops into the layout.
    const targets = dropTargetsFor(editor.state.doc, unitOf(editor, 'D'));
    const layoutEnd = editor.state.doc.child(0).nodeSize;
    expect(
      targets.some(
        target =>
          target.side && target.container > 0 && target.container < layoutEnd
      )
    ).toBe(false);
    expect(isBlockEditorSafe(markdownOf(editor) ?? '', schema)).toBe(true);
  });

  it('moves a block into a column and back out, keeping its Markdown', () => {
    const source = `${TWO}\n\n__Bold__ *star*\n`;
    const editor = openTestEditor(source);
    const left = columnOf(editor, 'Left');
    expect(
      drop(editor, unitOf(editor, 'Bold'), { container: left, index: 1 })
    ).toBe(true);
    expect(markdownOf(editor)).toBe(
      ':::: columns\n::: column\nLeft\n\n__Bold__ *star*\n:::\n::: column\nRight\n:::\n::::\n'
    );
    expect(
      drop(editor, unitOf(editor, 'Bold'), { container: TOP, index: 0 })
    ).toBe(true);
    expect(markdownOf(editor)).toBe(
      '__Bold__ *star*\n\n:::: columns\n::: column\nLeft\n:::\n::: column\nRight\n:::\n::::\n'
    );
    undo(editor);
    undo(editor);
    expect(markdownOf(editor)).toBe(source);
  });

  it('moves a block between columns', () => {
    const editor = openTestEditor(
      ':::: columns\n::: column\nA\n\nB\n:::\n::: column\nC\n:::\n::::\n'
    );
    expect(
      drop(editor, unitOf(editor, 'B'), {
        container: columnOf(editor, 'C'),
        index: 1
      })
    ).toBe(true);
    expect(markdownOf(editor)).toBe(
      ':::: columns\n::: column\nA\n:::\n::: column\nC\n\nB\n:::\n::::\n'
    );
  });

  it('removes a column its last block leaves; one column left unwraps the layout', () => {
    const three =
      ':::: columns\n::: column\nA\n:::\n::: column\nB\n:::\n::: column\nC\n:::\n::::\n';
    const editor = openTestEditor(three);
    expect(
      drop(editor, unitOf(editor, 'B'), { container: TOP, index: 1 })
    ).toBe(true);
    expect(markdownOf(editor)).toBe(
      ':::: columns\n::: column\nA\n:::\n::: column\nC\n:::\n::::\n\nB\n'
    );
    expect(
      drop(editor, unitOf(editor, 'A'), {
        container: columnOf(editor, 'C'),
        index: 1
      })
    ).toBe(true);
    expect(markdownOf(editor)).toBe('C\n\nA\n\nB\n');
    undo(editor);
    undo(editor);
    expect(markdownOf(editor)).toBe(three);
  });

  it('moves a block alone in its column beside another column', () => {
    const editor = openTestEditor(
      ':::: columns\n::: column\nA\n:::\n::: column\nB\n:::\n::: column\nC\n:::\n::::\n'
    );
    expect(
      drop(editor, unitOf(editor, 'A'), {
        container: columnOf(editor, 'C'),
        index: 0,
        side: DROP_SIDES.right
      })
    ).toBe(true);
    expect(markdownOf(editor)).toBe(
      ':::: columns\n::: column\nB\n:::\n::: column\nC\n:::\n::: column\nA\n:::\n::::\n'
    );
    // Beside its own column it would change nothing: not offered.
    const targets = dropTargetsFor(editor.state.doc, unitOf(editor, 'A'));
    expect(targets).not.toContainEqual({
      container: columnOf(editor, 'C'),
      index: 0,
      side: DROP_SIDES.right
    });
  });

  it('drops a list item into a column as a list of its own', () => {
    const editor = openTestEditor(`- a\n- b\n\n${TWO}\n`);
    expect(
      drop(editor, unitOf(editor, 'b'), {
        container: columnOf(editor, 'Right'),
        index: 1
      })
    ).toBe(true);
    expect(markdownOf(editor)).toBe(
      '- a\n\n:::: columns\n::: column\nLeft\n:::\n::: column\nRight\n\n- b\n:::\n::::\n'
    );
  });

  it('keeps CRLF and the lenient fences of a layout a block moves into', () => {
    const source =
      '::: {.columns}\r\n:::{.column}\r\nA\r\n:::\r\n:::{.column}\r\nB\r\n:::\r\n:::\r\n\r\nC\r\n';
    const editor = openTestEditor(source);
    expect(
      drop(editor, unitOf(editor, 'C'), {
        container: columnOf(editor, 'A'),
        index: 1
      })
    ).toBe(true);
    expect(markdownOf(editor)).toBe(
      '::: {.columns}\r\n:::{.column}\r\nA\r\n\r\nC\r\n:::\r\n:::{.column}\r\nB\r\n:::\r\n:::\r\n'
    );
  });

  it('refuses a drop that would end the column early', () => {
    const editor = openTestEditor(`${TWO}\n\nText\n:::\n`);
    const before = markdownOf(editor);
    expect(
      drop(editor, unitOf(editor, 'Text'), {
        container: columnOf(editor, 'Left'),
        index: 1
      })
    ).toBe(false);
    expect(markdownOf(editor)).toBe(before);
  });

  it('moves a whole layout only between top-level blocks', () => {
    const editor = openTestEditor(`A\n\n${TWO}\n\nB\n`);
    const targets = dropTargetsFor(editor.state.doc, blockAt(editor, 1));
    expect(targets).toEqual([
      { container: TOP, index: 0 },
      { container: TOP, index: 3 }
    ]);
    expect(drop(editor, blockAt(editor, 1), { container: TOP, index: 3 })).toBe(
      true
    );
    expect(markdownOf(editor)).toBe(`A\n\nB\n\n${TWO}\n`);
  });

  it.each(CORPUS)(
    '%s: every column block dropped first and last keeps the other blocks as written',
    (_name, source) => {
      const editor = openTestEditor(source);
      const others = segmentMarkdown(source)
        .blocks.filter(block => block.kind !== BLOCK_KINDS.columns)
        .map(block => block.source);
      const count = columnChildren(editor.state.doc).length;
      let moves = 0;
      for (let index = 0; index < count; index += 1) {
        const { node, position } = columnChildren(editor.state.doc)[index];
        if (node.type.name === BLOCK_NODES.paragraph && node.childCount === 0) {
          continue;
        }
        const childSource = (() => {
          const serialized = currentSerialization(editor.state);
          for (const top of serialized?.written ?? []) {
            for (const column of top.children ?? []) {
              for (const child of column) {
                const unit = blockUnitAt(editor.state.doc, position);
                if (
                  unit &&
                  child.position === unit.index &&
                  editor.state.doc.resolve(position).index(0) === top.position
                ) {
                  return serialized?.markdown.slice(child.from, child.to);
                }
              }
            }
          }
          return undefined;
        })();
        const targets = dropTargetsFor(editor.state.doc, position);
        for (const target of [targets[0], targets[targets.length - 1]]) {
          const transaction = target
            ? moveUnitTransaction(editor.state, position, target)
            : null;
          if (!transaction) {
            continue;
          }
          editor.view.dispatch(transaction);
          moves += 1;
          const markdown = markdownOf(editor) ?? '';
          for (const other of others) {
            expect(markdown).toContain(other);
          }
          if (childSource) {
            expect(markdown).toContain(childSource);
          }
          expect(isBlockEditorSafe(markdown, schema)).toBe(true);
          undo(editor);
          expect(markdownOf(editor)).toBe(source);
        }
      }
      expect(moves > 0 || count === 0).toBe(true);
    }
  );
});

describe('the block menu, "+" and the line keys in columns', () => {
  it('moves, duplicates and deletes inside the column', () => {
    const editor = openTestEditor(
      ':::: columns\n::: column\nA\n\nB\n:::\n::: column\nC\n:::\n::::\n'
    );
    expect(moveUnitStepTransaction(editor.state, unitOf(editor, 'A'), -1)).toBe(
      null
    );
    editor.view.dispatch(
      moveUnitStepTransaction(editor.state, unitOf(editor, 'A'), 1) ??
        editor.state.tr
    );
    expect(markdownOf(editor)).toBe(
      ':::: columns\n::: column\nB\n\nA\n:::\n::: column\nC\n:::\n::::\n'
    );
    editor.view.dispatch(
      duplicateUnitTransaction(editor.state, unitOf(editor, 'C')) ??
        editor.state.tr
    );
    expect(markdownOf(editor)).toBe(
      ':::: columns\n::: column\nB\n\nA\n:::\n::: column\nC\n\nC\n:::\n::::\n'
    );
    editor.view.dispatch(
      deleteUnitTransaction(editor.state, unitOf(editor, 'B')) ??
        editor.state.tr
    );
    expect(markdownOf(editor)).toBe(
      ':::: columns\n::: column\nA\n:::\n::: column\nC\n\nC\n:::\n::::\n'
    );
    // The last block of a column takes the column; one column left unwraps.
    editor.view.dispatch(
      deleteUnitTransaction(editor.state, unitOf(editor, 'A')) ??
        editor.state.tr
    );
    expect(markdownOf(editor)).toBe('C\n\nC\n');
  });

  it('deletes the whole layout from a block of it', () => {
    const editor = openTestEditor(`A\n\n${TWO}\n\nB\n`);
    const layout = layoutPositionOf(editor.state.doc, unitOf(editor, 'Right'));
    expect(layout).not.toBeNull();
    editor.view.dispatch(
      deleteUnitTransaction(editor.state, layout ?? 0) ?? editor.state.tr
    );
    expect(markdownOf(editor)).toBe('A\n\nB\n');
    undo(editor);
    expect(markdownOf(editor)).toBe(`A\n\n${TWO}\n\nB\n`);
  });

  it('turns a block of a column into a heading, in its column', () => {
    const editor = openTestEditor(`${TWO}\n`);
    expect(
      turnUnitInto(editor, unitOf(editor, 'Right'), TURN_INTO_KINDS.heading2)
    ).toBe(true);
    expect(markdownOf(editor)).toBe(`${TWO}\n`.replace('Right', '## Right'));
  });

  it('"+" adds an empty line in the column with the / menu, without column commands', () => {
    const editor = openTestEditor(`${TWO}\n`);
    const inserted = insertBlockNextTo(
      editor.state,
      unitOf(editor, 'Left'),
      INSERT_SIDES.below
    );
    expect(inserted?.lineStart).not.toBeNull();
    if (!inserted || inserted.lineStart === null) {
      return;
    }
    editor.view.dispatch(
      openSlashMenuOnLine(inserted.transaction, inserted.lineStart)
    );
    expect(activeSlash(editor.state)?.isLineMenu).toBe(true);
    const labels = [
      ...(editor.view.dom.parentElement?.querySelectorAll(
        '.cm-tooltip-autocomplete .cm-completionLabel'
      ) ?? [])
    ].map(label => label.textContent);
    expect(labels).toHaveLength(17);
    expect(labels).not.toContain('2 columns');
    type(editor, 'h1');
    press(editor, 'Enter');
    type(editor, 'Head');
    expect(markdownOf(editor)).toBe(
      ':::: columns\n::: column\nLeft\n\n# Head\n:::\n::: column\nRight\n:::\n::::\n'
    );
  });

  it('⌥↓, ⇧⌥↓ and ⌘⇧K act on the block in the column', () => {
    const editor = openTestEditor(
      ':::: columns\n::: column\nA\n\nB\n:::\n::: column\nC\n:::\n::::\n'
    );
    caretIn(editor, 'A', 0);
    press(editor, 'ArrowDown', { isAlt: true });
    expect(markdownOf(editor)).toBe(
      ':::: columns\n::: column\nB\n\nA\n:::\n::: column\nC\n:::\n::::\n'
    );
    // At the edge of its column: nothing moves.
    press(editor, 'ArrowDown', { isAlt: true });
    expect(markdownOf(editor)).toBe(
      ':::: columns\n::: column\nB\n\nA\n:::\n::: column\nC\n:::\n::::\n'
    );
    caretIn(editor, 'C', 0);
    press(editor, 'ArrowDown', { isAlt: true, isShift: true });
    expect(markdownOf(editor)).toBe(
      ':::: columns\n::: column\nB\n\nA\n:::\n::: column\nC\n\nC\n:::\n::::\n'
    );
    caretIn(editor, 'B', 0);
    press(editor, 'k', { isMod: true, isShift: true });
    expect(markdownOf(editor)).toBe(
      ':::: columns\n::: column\nA\n:::\n::: column\nC\n\nC\n:::\n::::\n'
    );
  });

  it('formatting keys and ⌘K work on blocks in columns', () => {
    const editor = openTestEditor(`${TWO}\n`);
    caretIn(editor, 'Left', 1);
    press(editor, '1', { isMod: true, isAlt: true });
    caretIn(editor, 'Right', 1);
    press(editor, '8', { isMod: true, isShift: true });
    expect(markdownOf(editor)).toBe(
      ':::: columns\n::: column\n# Left\n:::\n::: column\n- Right\n:::\n::::\n'
    );
    press(editor, '.', { isMod: true, isShift: true });
    expect(markdownOf(editor)).toBe(
      ':::: columns\n::: column\n# Left\n:::\n::: column\n> - Right\n:::\n::::\n'
    );
    selectText(editor, 'Left');
    press(editor, 'b', { isMod: true });
    press(editor, 'k', { isMod: true });
    expect(linkFieldStateOf(editor.state).href).toBe('url');
    commitLinkEdit(editor.view, 'https://a.b');
    expect(markdownOf(editor)).toBe(
      ':::: columns\n::: column\n# [**Left**](https://a.b)\n:::\n::: column\n> - Right\n:::\n::::\n'
    );
    expect(isBlockEditorSafe(markdownOf(editor) ?? '', schema)).toBe(true);
  });

  it('a layout an edit leaves with one column is unwrapped', () => {
    const editor = openTestEditor(`${TWO}\n\nAfter\n`);
    const layout = editor.state.doc.child(0);
    // Remove the second column by hand (as a cross-column delete could).
    const second = 1 + layout.child(0).nodeSize;
    editor.view.dispatch(
      editor.state.tr.delete(second, second + layout.child(1).nodeSize)
    );
    expect(markdownOf(editor)).toBe('Left\n\nAfter\n');
  });
});

describe('the / column commands', () => {
  it('are offered after the 16 commands, by number', () => {
    const labels = noteMessages.formatting.slashCommands;
    const columns = noteMessages.formatting.columns.commands;
    expect(
      slashMenuOptions(labels, '', false, columns).map(option => option.label)
    ).toEqual([...Object.values(labels), ...Object.values(columns)]);
    expect(
      slashMenuOptions(labels, '3', false, columns).map(option => option.id)
    ).toEqual(['columns3']);
  });

  it.each([2, 3, 4, 5])(
    '/%i columns inserts that many empty columns',
    count => {
      const editor = openTestEditor('Intro\n');
      caretIn(editor, 'Intro', 5);
      press(editor, 'Enter');
      type(editor, `/${count}`);
      press(editor, 'Enter');
      const empty = '::: column\n:::\n';
      expect(markdownOf(editor)).toBe(
        `Intro\n\n:::: columns\n${empty.repeat(count)}::::\n`
      );
      type(editor, 'In the first');
      expect(markdownOf(editor)).toBe(
        `Intro\n\n:::: columns\n::: column\nIn the first\n:::\n${empty.repeat(count - 1)}::::\n`
      );
      expect(isBlockEditorSafe(markdownOf(editor) ?? '', schema)).toBe(true);
      for (let step = 0; step < 6; step += 1) {
        undo(editor);
      }
      expect(markdownOf(editor)).toBe('Intro\n');
    }
  );
});

describe('find and the table of contents see the columns', () => {
  it('finds text in columns, never the fences', () => {
    const editor = openTestEditor(`${TWO}\n\ncolumn\n`);
    const index = buildFindIndex(editor.state.doc);
    expect(index.text).toContain('Left');
    expect(index.text).toContain('Right');
    expect(index.text).not.toContain(':::');
    expect(index.text.match(/column/g)).toHaveLength(1);
  });

  it('lists headings inside columns in document order', () => {
    const editor = openTestEditor(
      '[TOC]\n\n# Top\n\n:::: columns\n::: column\n## Left head\n:::\n::: column\n## Right head\n:::\n::::\n\n# After\n'
    );
    const card = editor.view.dom.querySelector('.cm-lp-toc');
    expect(
      [...(card?.querySelectorAll('.cm-lp-toc-text') ?? [])].map(
        entry => entry.textContent
      )
    ).toEqual(['Top', 'Left head', 'Right head', 'After']);
  });
});

describe('Markdown positions inside columns (image paste, /image, /database)', () => {
  it('hands out the caret offset inside a column block', () => {
    const source = `Intro\n\n${TWO}\n`;
    const editor = openTestEditor(source);
    caretIn(editor, 'Right', 2);
    const offset = markdownOffsetAt(editor.state, editor.state.selection.from);
    expect(offset).toBe(source.indexOf('Right') + 2);
    const caret = markdownCaret(editor.state);
    expect(caret.offset).toBe(source.indexOf('Right') + 'Right'.length);
  });

  it('inserts blocks after the caret block, in its column', () => {
    const editor = openTestEditor(`${TWO}\n`);
    caretIn(editor, 'Left', 4);
    const caret = markdownCaret(editor.state);
    editor.view.dispatch(
      insertMarkdownBlocks(
        editor.state,
        `![a](autumn-image://3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f)`,
        caret.insertAt
      )
    );
    expect(markdownOf(editor)).toBe(
      ':::: columns\n::: column\nLeft\n\n![a](autumn-image://3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f)\n:::\n::: column\nRight\n:::\n::::\n'
    );
  });

  it('puts a database block on the emptied line in a column', () => {
    const editor = openTestEditor(
      ':::: columns\n::: column\nLeft\n:::\n::: column\n:::\n::::\n'
    );
    const column = columnChildren(editor.state.doc)[1];
    editor.view.dispatch(
      editor.state.tr.setSelection(
        TextSelection.create(editor.state.doc, column.position + 1)
      )
    );
    editor.view.dispatch(
      insertBlocksAtCaret(
        editor.state,
        '~~~autumn-database\n7c1d2e3f-4a5b-4c6d-8e7f-90a1b2c3d4e5\n~~~'
      )
    );
    // The caret waits on an empty line after the block, in the same column.
    expect(markdownOf(editor)).toBe(
      ':::: columns\n::: column\nLeft\n:::\n::: column\n~~~autumn-database\n7c1d2e3f-4a5b-4c6d-8e7f-90a1b2c3d4e5\n~~~\n\n:::\n::::\n'
    );
    expect(editor.state.selection.$from.parent.type.name).toBe('paragraph');
  });

  const MEETING = '<!-- meeting: 0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f -->';

  it.each([
    ['a list', '- one\n- two\n', 'one'],
    ['a quote', '> quoted\n', 'quoted'],
    ['a table', '| A | B |\n| --- | --- |\n| a | b |\n', 'A']
  ])(
    'puts the caret into %s right after an inserted block, with no blank line',
    (_, after, caretText) => {
      const editor = openTestEditor(`Intro\n\n${after}`);
      caretIn(editor, 'Intro', 5);
      editor.view.dispatch(insertBlocksAtCaret(editor.state, MEETING));
      expect(markdownOf(editor)).toBe(`Intro\n\n${MEETING}\n\n${after}`);
      expect(editor.state.selection.$from.parent.textContent).toBe(caretText);
    }
  );

  it('adds an empty line when a block follows that cannot hold the caret', () => {
    const other = '<!-- meeting: 1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d -->';
    const editor = openTestEditor(`Intro\n\n${other}\n`);
    caretIn(editor, 'Intro', 5);
    editor.view.dispatch(insertBlocksAtCaret(editor.state, MEETING));
    const { $from } = editor.state.selection;
    expect($from.parent.type.name).toBe(BLOCK_NODES.paragraph);
    expect($from.parent.content.size).toBe(0);
    expect(markdownOf(editor)).toContain(`${MEETING}\n\n`);
    expect(markdownOf(editor)).toContain(other);
  });

  const ATOM_COLUMNS = `:::: columns\n::: column\n<!-- meeting: 1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d -->\n:::\n::: column\n<!-- meeting: 2b3c4d5e-6f70-4b8c-9d0e-1f2a3b4c5d6e -->\n:::\n::::`;

  it.each([
    ['at the end of the note', `Intro\n\n${ATOM_COLUMNS}\n`],
    ['with text after it', `Intro\n\n${ATOM_COLUMNS}\n\nAfter\n`]
  ])(
    'adds an empty line before a layout that starts with a block, %s',
    (_, source) => {
      const editor = openTestEditor(source);
      caretIn(editor, 'Intro', 5);
      editor.view.dispatch(insertBlocksAtCaret(editor.state, MEETING));
      const { selection } = editor.state;
      expect(selection).toBeInstanceOf(TextSelection);
      expect(selection.$from.parent.type.name).toBe(BLOCK_NODES.paragraph);
      expect(selection.$from.parent.content.size).toBe(0);
      // The empty line sits between the new block and the layout.
      expect(selection.$from.depth).toBe(1);
      expect(
        editor.state.doc.resolve(selection.$from.after()).nodeAfter?.type.name
      ).toBe(BLOCK_NODES.columns);
    }
  );

  it('puts the caret into a layout that starts with text', () => {
    const editor = openTestEditor(`Intro\n\n${TWO}\n`);
    caretIn(editor, 'Intro', 5);
    editor.view.dispatch(insertBlocksAtCaret(editor.state, MEETING));
    expect(markdownOf(editor)).toBe(`Intro\n\n${MEETING}\n\n${TWO}\n`);
    expect(editor.state.selection.$from.parent.textContent).toBe('Left');
  });

  it('pastes a layout into a column as its blocks', () => {
    const slice = markdownSlice(`${TWO}\n`, schema, true);
    const names: string[] = [];
    slice.content.forEach(node => names.push(node.type.name));
    expect(names).toEqual([BLOCK_NODES.paragraph, BLOCK_NODES.paragraph]);
  });

  it('jumps from the contents card to a heading in a column', () => {
    const editor = openTestEditor(
      '[TOC]\n\n:::: columns\n::: column\nText\n:::\n::: column\n## Right head\n:::\n::::\n'
    );
    const position = tocHeadingPosition(editor.state, 0);
    expect(position).not.toBeNull();
    expect(editor.state.doc.resolve(position ?? 0).parent.textContent).toBe(
      'Right head'
    );
  });
});
