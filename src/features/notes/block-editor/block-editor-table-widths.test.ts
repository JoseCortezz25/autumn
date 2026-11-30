// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import type { Editor } from '@tiptap/core';
import { getSchema } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { NodeSelection } from '@tiptap/pm/state';
import {
  caretIn,
  destroyTestEditors,
  markdownOf,
  openTestEditor,
  pointer,
  press,
  setRect,
  type
} from './block-editor-test-harness';
import { sliceMarkdown } from './block-editor-commands';
import {
  deleteUnitTransaction,
  duplicateUnitTransaction,
  moveUnitTransaction
} from './block-units';
import { createBlockEditorExtensions } from './extensions/block-editor-extensions';
import { BLOCK_NODES } from './extensions/block-schema';
import {
  findSummaryOf,
  openFindInBlocks,
  setFindQuery
} from './extensions/find-in-note';
import {
  COLUMN_RESIZE_CLASS,
  SIZED_TABLE_CLASS,
  dragStartWidths,
  draggedWidths,
  tableColumnWidthsTransaction
} from './extensions/table-column-resize';
import {
  BLOCK_ORIGINS,
  isBlockEditorSafe,
  loadBlockDocument
} from './markdown/block-document';
import { segmentMarkdown } from './markdown/markdown-segmenter';

/**
 * Table column widths (`<!-- table-widths: … -->` on the line above a
 * table): read as the table's widths, written back byte for byte while
 * unchanged, carried with the table, and resized from the column borders.
 */

const schema = getSchema(createBlockEditorExtensions());

afterEach(destroyTestEditors);

const BODY =
  '| Name | Status | Notes |\n| :--- | :---: | ---: |\n| **Alpha** | ==done== | see [[Plan]] |';
const COMMENT = '<!-- table-widths: 160 240 120 -->';
const TABLE = `${COMMENT}\n${BODY}`;
const NOTE = `Intro\n\n${TABLE}\n\nOutro\n`;

/** The first table of `doc` and the position before it. */
function tableOf(doc: ProseMirrorNode): {
  node: ProseMirrorNode;
  position: number;
} {
  let found: { node: ProseMirrorNode; position: number } | null = null;
  doc.descendants((node, position) => {
    if (found === null && node.type.name === BLOCK_NODES.table) {
      found = { node, position };
    }
    return found === null;
  });
  if (!found) {
    throw new Error('No table');
  }
  return found;
}

function setWidths(
  editor: Editor,
  widths: ReadonlyArray<number | null>
): boolean {
  const transaction = tableColumnWidthsTransaction(
    editor.state,
    tableOf(editor.state.doc).position,
    widths
  );
  if (transaction) {
    editor.view.dispatch(transaction);
  }
  return transaction !== null;
}

function undo(editor: Editor): void {
  press(editor, 'z', { isMod: true });
}

function selectTable(editor: Editor): void {
  editor.view.dispatch(
    editor.state.tr.setSelection(
      NodeSelection.create(editor.state.doc, tableOf(editor.state.doc).position)
    )
  );
}

describe('reading the widths comment', () => {
  it('makes a valid comment the table’s widths, not a block', () => {
    const loaded = loadBlockDocument(NOTE, schema);
    expect(loaded.origins).toEqual([
      BLOCK_ORIGINS.native,
      BLOCK_ORIGINS.native,
      BLOCK_ORIGINS.native
    ]);
    expect(loaded.content[1]).toMatchObject({
      type: BLOCK_NODES.table,
      attrs: {
        markdown: BODY,
        columnWidths: [160, 240, 120],
        widthsComment: COMMENT
      }
    });
    const { blocks } = segmentMarkdown(NOTE);
    expect(blocks.map(block => block.kind)).toEqual([
      'paragraph',
      'table',
      'paragraph'
    ]);
    expect(blocks[1].source).toBe(TABLE);
  });

  it.each([
    ['fewer tokens', '<!-- table-widths: 200 -->', [200, null, null]],
    ['more tokens', '<!-- table-widths: 90 auto 140 300 -->', [90, null, 140]],
    ['lenient spacing', '<!--table-widths:120   auto 80-->', [120, null, 80]],
    ['auto only', '<!-- table-widths: auto auto auto -->', [null, null, null]]
  ])(
    'fits %s to the columns and writes it back as is',
    (_, comment, widths) => {
      const note = `${comment}\n${BODY}\n`;
      const loaded = loadBlockDocument(note, schema);
      expect(loaded.origins).toEqual([BLOCK_ORIGINS.native]);
      expect(loaded.content[0].attrs?.columnWidths).toEqual(widths);
      expect(isBlockEditorSafe(note, schema)).toBe(true);
      expect(markdownOf(openTestEditor(note))).toBe(note);
    }
  );

  it.each([
    ['bad tokens', `<!-- table-widths: 120 wide 80 -->\n${BODY}\n`],
    ['a zero width', `<!-- table-widths: 0 120 80 -->\n${BODY}\n`],
    ['no tokens', `<!-- table-widths: -->\n${BODY}\n`],
    ['a blank line before the table', `${COMMENT}\n\n${BODY}\n`],
    ['no table below', `${COMMENT}\nJust text\n`],
    ['an indented comment', `  ${COMMENT}\n${BODY}\n`],
    ['another comment', `<!-- table-width: 160 -->\n${BODY}\n`]
  ])('keeps an invalid comment as it is: %s', (_, note) => {
    const loaded = loadBlockDocument(note, schema);
    expect(loaded.origins[0]).toBe(BLOCK_ORIGINS.fallback);
    const table = loaded.content.find(node => node.type === BLOCK_NODES.table);
    expect(table?.attrs?.columnWidths ?? null).toBeNull();
    expect(isBlockEditorSafe(note, schema)).toBe(true);
    expect(markdownOf(openTestEditor(note))).toBe(note);
  });

  it('reads a comment right below a paragraph line, and in a quote', () => {
    const note = `Above\n${TABLE}\n\n> ${COMMENT}\n> ${BODY.split('\n').join('\n> ')}\n`;
    const loaded = loadBlockDocument(note, schema);
    expect(loaded.origins).toEqual([
      BLOCK_ORIGINS.native,
      BLOCK_ORIGINS.native,
      BLOCK_ORIGINS.native
    ]);
    expect(markdownOf(openTestEditor(note))).toBe(note);
  });

  it('is not shown, and find never matches it', () => {
    const editor = openTestEditor(NOTE);
    expect(editor.view.dom.textContent).not.toContain('table-widths');
    openFindInBlocks(editor.view);
    for (const query of ['table-widths', '240', '<!--']) {
      setFindQuery(editor.view, query);
      expect(findSummaryOf(editor.state)?.matchCount).toBe(0);
    }
    setFindQuery(editor.view, 'Alpha');
    expect(findSummaryOf(editor.state)?.matchCount).toBe(1);
  });
});

describe('writing the widths comment', () => {
  it('keeps the comment when a cell is edited', () => {
    const editor = openTestEditor(NOTE);
    caretIn(editor, 'Alpha', 5);
    type(editor, '!');
    expect(markdownOf(editor)).toBe(
      `Intro\n\n${COMMENT}\n| Name | Status | Notes |\n| :--- | :---: | ---: |\n| **Alpha!** | ==done== | see [[Plan]] |\n\nOutro\n`
    );
  });

  it('a new row keeps the comment, the alignments and the columns, as one undo step', () => {
    const editor = openTestEditor(NOTE);
    caretIn(editor, 'Alpha', 5);
    press(editor, 'Enter');
    expect(markdownOf(editor)).toBe(
      `Intro\n\n${COMMENT}\n${BODY}\n|  |  |  |\n\nOutro\n`
    );
    expect(tableOf(editor.state.doc).node.attrs.columnWidths).toEqual([
      160, 240, 120
    ]);
    const box = editor.view.dom.querySelector('.cm-lp-table');
    expect(box?.querySelectorAll('col')).toHaveLength(3);
    const cells = [...(box?.querySelectorAll('tr:last-child td') ?? [])];
    expect(
      cells.map(cell =>
        ['left', 'center', 'right'].find(alignment =>
          cell.classList.contains(`cm-lp-align-${alignment}`)
        )
      )
    ).toEqual(['left', 'center', 'right']);
    undo(editor);
    expect(markdownOf(editor)).toBe(NOTE);
    press(editor, 'Enter');
    type(editor, 'x');
    expect(markdownOf(editor)).toBe(
      `Intro\n\n${COMMENT}\n${BODY}\n| x |  |  |\n\nOutro\n`
    );
  });

  it('normalizes a comment with another token count once the table is rewritten', () => {
    const editor = openTestEditor(
      `<!-- table-widths: 90 auto 140 300 -->\n${BODY}\n`
    );
    caretIn(editor, 'Alpha', 5);
    type(editor, '!');
    expect(markdownOf(editor)?.split('\n')[0]).toBe(
      '<!-- table-widths: 90 auto 140 -->'
    );
  });

  it('a resize rewrites only the comment line, as one undo step', () => {
    const editor = openTestEditor(NOTE);
    caretIn(editor, 'Intro', 5);
    type(editor, '.');
    expect(setWidths(editor, [200, 240, 120])).toBe(true);
    expect(markdownOf(editor)).toBe(
      `Intro.\n\n<!-- table-widths: 200 240 120 -->\n${BODY}\n\nOutro\n`
    );
    undo(editor);
    expect(markdownOf(editor)).toBe(`Intro.\n\n${TABLE}\n\nOutro\n`);
    undo(editor);
    expect(markdownOf(editor)).toBe(NOTE);
  });

  it('a resize of an untouched table without widths adds the comment above it', () => {
    const editor = openTestEditor(`Intro\n\n${BODY}\n`);
    expect(setWidths(editor, [100.4, 220, 80])).toBe(true);
    expect(markdownOf(editor)).toBe(
      `Intro\n\n<!-- table-widths: 100 220 80 -->\n${BODY}\n`
    );
    expect(setWidths(editor, [100, 220, 80])).toBe(false);
  });

  it('a resize of an edited table writes the regenerated table below the comment', () => {
    const editor = openTestEditor('|a|b|\n|-|-|\n|1|2|\n');
    caretIn(editor, '1', 1);
    type(editor, 'x');
    setWidths(editor, [120, null]);
    expect(markdownOf(editor)).toBe(
      '<!-- table-widths: 120 auto -->\n| a | b |\n| --- | --- |\n| 1x | 2 |\n'
    );
  });

  it('every column back to auto removes the comment', () => {
    const editor = openTestEditor(NOTE);
    setWidths(editor, [null, null, null]);
    expect(markdownOf(editor)).toBe(`Intro\n\n${BODY}\n\nOutro\n`);
    expect(tableOf(editor.state.doc).node.attrs.columnWidths).toBeNull();
    undo(editor);
    expect(markdownOf(editor)).toBe(NOTE);
  });

  it('the same widths as written bring the comment back as written', () => {
    const lenient = `<!--table-widths:160 240 120-->\n${BODY}\n`;
    const editor = openTestEditor(lenient);
    setWidths(editor, [160, 300, 120]);
    setWidths(editor, [160, 240, 120]);
    expect(markdownOf(editor)).toBe(lenient);
  });
});

describe('the comment goes with its table', () => {
  const MOVE_NOTE = `A\n\n${TABLE}\n\nB\n`;

  it('moves, duplicates and deletes with the table (block menu)', () => {
    const editor = openTestEditor(MOVE_NOTE);
    const table = () => tableOf(editor.state.doc).position;
    editor.view.dispatch(
      duplicateUnitTransaction(editor.state, table()) ?? editor.state.tr
    );
    expect(markdownOf(editor)).toBe(`A\n\n${TABLE}\n\n${TABLE}\n\nB\n`);
    editor.view.dispatch(
      deleteUnitTransaction(editor.state, table()) ?? editor.state.tr
    );
    expect(markdownOf(editor)).toBe(MOVE_NOTE);
    editor.view.dispatch(
      moveUnitTransaction(editor.state, table(), {
        container: -1,
        index: 3
      }) ?? editor.state.tr
    );
    expect(markdownOf(editor)).toBe(`A\n\nB\n\n${TABLE}\n`);
  });

  it('moves and deletes with ⌥↑ / ⌥↓ and ⌘⇧K, and undo brings it back', () => {
    const editor = openTestEditor(MOVE_NOTE);
    caretIn(editor, 'Alpha', 0);
    press(editor, 'ArrowUp', { isAlt: true });
    expect(markdownOf(editor)).toBe(`${TABLE}\n\nA\n\nB\n`);
    press(editor, 'ArrowDown', { isAlt: true });
    press(editor, 'ArrowDown', { isAlt: true });
    expect(markdownOf(editor)).toBe(`A\n\nB\n\n${TABLE}\n`);
    press(editor, 'k', { isMod: true, isShift: true });
    expect(markdownOf(editor)).toBe('A\n\nB\n');
    // Quick key presses share one undo step: the table comes back whole.
    undo(editor);
    expect(markdownOf(editor)).toContain(`\n${TABLE}\n`);
  });

  it('copies with the table as Markdown', () => {
    const editor = openTestEditor(MOVE_NOTE);
    selectTable(editor);
    expect(sliceMarkdown(editor.state.selection.content())).toBe(TABLE);
  });

  it('pastes with the table', () => {
    const editor = openTestEditor('A\n');
    const transfer = new DataTransfer();
    transfer.setData('text/plain', `${TABLE}\n`);
    caretIn(editor, 'A', 1);
    editor.view.dom.dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData: transfer,
        bubbles: true,
        cancelable: true
      })
    );
    expect(tableOf(editor.state.doc).node.attrs.columnWidths).toEqual([
      160, 240, 120
    ]);
    expect(markdownOf(editor)).toContain(TABLE);
  });

  it('works in a column layout', () => {
    const note = `:::: columns\n::: column\n${TABLE}\n:::\n::: column\nRight\n:::\n::::\n`;
    expect(isBlockEditorSafe(note, schema)).toBe(true);
    const editor = openTestEditor(note);
    expect(markdownOf(editor)).toBe(note);
    setWidths(editor, [100, 240, 120]);
    expect(markdownOf(editor)).toBe(
      note.replace(COMMENT, '<!-- table-widths: 100 240 120 -->')
    );
  });
});

describe('drag widths', () => {
  it('the first resize freezes every column at its rendered width', () => {
    expect(dragStartWidths([null, null, null], [101.6, 80, 300.2], 1)).toEqual([
      102, 80, 300
    ]);
  });

  it('a later resize keeps the widths and fixes only the dragged auto column', () => {
    expect(dragStartWidths([120, null, null], [120, 90, 200], 1)).toEqual([
      120,
      90,
      null
    ]);
  });

  it('a column never gets narrower than the minimum', () => {
    expect(draggedWidths([120, 90, null], 1, -200)).toEqual([120, 48, null]);
    expect(draggedWidths([120, 90, null], 0, 35.6)).toEqual([156, 90, null]);
  });
});

describe('the table box', () => {
  /** A table laid out: 3 columns of 100 px from x = 200, rows 30 px from y = 100. */
  function layOutTable(editor: Editor): {
    box: HTMLElement;
    handle: HTMLElement;
  } {
    const box = editor.view.dom.querySelector<HTMLElement>('.cm-lp-table');
    const handle = box?.querySelector<HTMLElement>(`.${COLUMN_RESIZE_CLASS}`);
    const table = box?.querySelector('table');
    if (!box || !handle || !table) {
      throw new Error('No table box');
    }
    setRect(box, { top: 94, bottom: 196, left: 200, right: 800 });
    setRect(table, { top: 100, bottom: 190, left: 200, right: 500 });
    table.querySelectorAll('th').forEach((cell, column) => {
      setRect(cell, {
        top: 100,
        bottom: 130,
        left: 200 + 100 * column,
        right: 300 + 100 * column
      });
    });
    return { box, handle };
  }

  it('draws no column widths for a table without them (the Live layout)', () => {
    const editor = openTestEditor(`${BODY}\n`);
    const box = editor.view.dom.querySelector<HTMLElement>('.cm-lp-table');
    expect(box?.classList.contains(SIZED_TABLE_CLASS)).toBe(false);
    expect(box?.querySelectorAll('col')).toHaveLength(0);
    expect(box?.querySelector('table')?.style.width).toBe('');
  });

  it('sets each column’s width and the table’s through the CSSOM', () => {
    const editor = openTestEditor(NOTE);
    const box = editor.view.dom.querySelector<HTMLElement>('.cm-lp-table');
    expect(box?.classList.contains(SIZED_TABLE_CLASS)).toBe(true);
    const cols = [...(box?.querySelectorAll('col') ?? [])];
    expect(cols.map(col => (col as HTMLElement).style.width)).toEqual([
      '160px',
      '240px',
      '120px'
    ]);
    expect(box?.querySelector('table')?.style.width).toBe('520px');
    setWidths(editor, [null, null, null]);
    expect(box?.querySelectorAll('col')).toHaveLength(0);
  });

  it('shows the line near a column border, with the tooltip', () => {
    const editor = openTestEditor(`${BODY}\n`);
    const { box, handle } = layOutTable(editor);
    box.dispatchEvent(pointer('pointermove', 250, 120));
    expect(handle.classList).not.toContain(
      'block-editor__column-resize--visible'
    );
    box.dispatchEvent(pointer('pointermove', 402, 150));
    expect(handle.classList).toContain('block-editor__column-resize--visible');
    expect(handle.dataset.column).toBe('1');
    expect(handle.title).toBe(
      'Drag to resize the column (double-click to reset)'
    );
    expect(handle.getAttribute('tabindex')).toBeNull();
    box.dispatchEvent(pointer('pointerleave', 900, 150));
    expect(handle.classList).not.toContain(
      'block-editor__column-resize--visible'
    );
  });

  it('a drag freezes the columns and writes the widths once, on release', () => {
    const editor = openTestEditor(`${BODY}\n`);
    const { box, handle } = layOutTable(editor);
    box.dispatchEvent(pointer('pointermove', 400, 150));
    handle.dispatchEvent(pointer('pointerdown', 400, 150));
    document.dispatchEvent(pointer('pointermove', 420, 150));
    document.dispatchEvent(pointer('pointermove', 440, 150));
    expect(markdownOf(editor)).toBe(`${BODY}\n`);
    expect(box.querySelector('table')?.style.width).toBe('340px');
    document.dispatchEvent(pointer('pointerup', 440, 150));
    expect(markdownOf(editor)).toBe(
      `<!-- table-widths: 100 140 100 -->\n${BODY}\n`
    );
    undo(editor);
    expect(markdownOf(editor)).toBe(`${BODY}\n`);
  });

  it('Escape cancels a drag; a click without a drag writes nothing', () => {
    const editor = openTestEditor(NOTE);
    const { box, handle } = layOutTable(editor);
    box.dispatchEvent(pointer('pointermove', 300, 150));
    handle.dispatchEvent(pointer('pointerdown', 300, 150));
    document.dispatchEvent(pointer('pointermove', 360, 150));
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    );
    document.dispatchEvent(pointer('pointerup', 360, 150));
    expect(markdownOf(editor)).toBe(NOTE);
    expect(box.querySelector('col')?.style.width).toBe('160px');
    handle.dispatchEvent(pointer('pointerdown', 300, 150));
    document.dispatchEvent(pointer('pointerup', 301, 150));
    expect(markdownOf(editor)).toBe(NOTE);
  });

  it('a double-click on the line sets the column back to auto', () => {
    const editor = openTestEditor(NOTE);
    const { box, handle } = layOutTable(editor);
    box.dispatchEvent(pointer('pointermove', 400, 150));
    handle.dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true, cancelable: true })
    );
    expect(markdownOf(editor)).toBe(
      `Intro\n\n<!-- table-widths: 160 auto 120 -->\n${BODY}\n\nOutro\n`
    );
  });

  it('never takes the caret, the selection or keys from the cells', () => {
    const editor = openTestEditor(NOTE);
    const { box, handle } = layOutTable(editor);
    caretIn(editor, 'Alpha', 2);
    const selection = editor.state.selection;
    box.dispatchEvent(pointer('pointermove', 400, 150));
    handle.dispatchEvent(pointer('pointerdown', 400, 150));
    document.dispatchEvent(pointer('pointerup', 400, 150));
    expect(editor.state.selection.eq(selection)).toBe(true);
    type(editor, 'z');
    expect(markdownOf(editor)).toContain('**Alzpha**');
  });
});
