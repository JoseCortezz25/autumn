// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import type { Editor } from '@tiptap/core';
import { getSchema } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import type { Transaction } from '@tiptap/pm/state';
import { parseMarkdownTable } from '../model/markdown-table';
import type { MarkdownTable } from '../model/markdown-table';
import { splitTableMetadata } from '../model/table-metadata';
import {
  caretIn,
  destroyTestEditors,
  markdownOf,
  openTestEditor,
  press,
  selectText,
  type
} from './block-editor-test-harness';
import { createBlockEditorExtensions } from './extensions/block-editor-extensions';
import { BLOCK_NODES } from './extensions/block-schema';
import {
  HEADER_CELL_CLASS,
  TINT_CLASS_PREFIX
} from './extensions/table-appearance';
import { ADD_ROW_CLASS } from './extensions/table-column-resize';
import {
  TABLE_HEADERS,
  TABLE_SIDES,
  clearTableColumnTransaction,
  clearTableRowTransaction,
  deleteTableColumnTransaction,
  deleteTableRowTransaction,
  duplicateTableColumnTransaction,
  duplicateTableRowTransaction,
  insertTableColumnTransaction,
  insertTableRowTransaction,
  moveTableColumnTransaction,
  moveTableRowTransaction,
  setTableColumnTintTransaction,
  setTableHeaderTransaction,
  setTableRowTintTransaction
} from './extensions/table-structure';
import {
  BLOCK_ORIGINS,
  isBlockEditorSafe,
  loadBlockDocument
} from './markdown/block-document';
import { segmentMarkdown } from './markdown/markdown-segmenter';

/**
 * Table style metadata (`<!-- table-style: … -->` above a table, next to
 * the widths comment): read as the table's header row / header column and
 * tints, written back byte for byte while unchanged, shown as cell classes,
 * and kept in step with every structural change (rows and columns
 * inserted, duplicated, cleared, deleted and moved, the rows Enter, Tab
 * and the "+" bar add), each one undo step.
 */

const schema = getSchema(createBlockEditorExtensions());

afterEach(destroyTestEditors);

const BODY =
  '| A | B | C |\n| --- | :---: | ---: |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |';
const WIDTHS = '<!-- table-widths: 100 auto 140 -->';
const STYLE =
  '<!-- table-style: header-column=on row-colors=2:blue column-colors=1:gray -->';

function note(table: string): string {
  return `Intro\n\n${table}\n\nOutro\n`;
}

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

/** The written table of a note made by `note`: its comments and its GFM model. */
function writtenTable(editor: Editor): {
  widths: string;
  style: string;
  isStyleFirst: boolean;
  table: MarkdownTable | null;
} {
  const markdown = markdownOf(editor) ?? '';
  const block = markdown.split('\n\n')[1] ?? '';
  const split = splitTableMetadata(block);
  return {
    widths: split.widthsComment,
    style: split.styleComment,
    isStyleFirst: split.isStyleFirst,
    table: parseMarkdownTable(split.table)
  };
}

function run(
  editor: Editor,
  build: (state: Editor['state'], position: number) => Transaction | null
): void {
  const transaction = build(editor.state, tableOf(editor.state.doc).position);
  if (!transaction) {
    throw new Error('Nothing to do');
  }
  editor.view.dispatch(transaction);
}

function undo(editor: Editor): void {
  press(editor, 'z', { isMod: true });
}

/** Cell elements of the first table, row by row. */
function cellElements(editor: Editor): HTMLElement[][] {
  const rows = editor.view.dom.querySelectorAll('.cm-lp-table tr');
  return [...rows].map(row =>
    [...row.children].filter(
      (cell): cell is HTMLElement => cell instanceof HTMLElement
    )
  );
}

function cellTypes(editor: Editor): string[][] {
  const types: string[][] = [];
  tableOf(editor.state.doc).node.forEach(row => {
    const cells: string[] = [];
    row.forEach(cell => cells.push(cell.type.name));
    types.push(cells);
  });
  return types;
}

describe('reading the style comment', () => {
  it('makes a valid comment the table’s style, not a block', () => {
    const source = note(`${STYLE}\n${BODY}`);
    const loaded = loadBlockDocument(source, schema);
    expect(loaded.origins).toEqual([
      BLOCK_ORIGINS.native,
      BLOCK_ORIGINS.native,
      BLOCK_ORIGINS.native
    ]);
    const table = loaded.content[1];
    expect(table.attrs).toMatchObject({
      headerRow: true,
      headerColumn: true,
      columnTints: [null, 'gray', null],
      styleComment: STYLE,
      isStyleFirst: false
    });
    expect(table.content?.map(row => row.attrs?.tint)).toEqual([
      null,
      null,
      'blue'
    ]);
  });

  it.each([
    [`${WIDTHS}\n${STYLE}\n${BODY}`],
    [`${STYLE}\n${WIDTHS}\n${BODY}`],
    [`${STYLE}\n${BODY}`],
    [`<!--table-style:HEADER-ROW = off-->\n${BODY}`],
    // Indices past the table are kept as written while untouched.
    [`<!-- table-style: row-colors=9:red -->\n${BODY}`]
  ])('writes an untouched table back byte for byte: %s', table => {
    const source = note(table);
    expect(isBlockEditorSafe(source, schema)).toBe(true);
    expect(segmentMarkdown(source).blocks).toHaveLength(3);
    expect(markdownOf(openTestEditor(source))).toBe(source);
  });

  it.each([
    [`<!-- table-style: zebra=on -->\n${BODY}`],
    [`<!-- table-style: row-colors=1:magenta -->\n${BODY}`],
    [`${STYLE}\n${STYLE}\n${BODY}`],
    [`${STYLE}\n\n${BODY}`],
    [`${STYLE}\nNot a table`]
  ])('keeps anything else as an ordinary comment: %s', table => {
    const source = note(table);
    expect(isBlockEditorSafe(source, schema)).toBe(true);
    const editor = openTestEditor(source);
    expect(markdownOf(editor)).toBe(source);
    let tables = 0;
    editor.state.doc.descendants(node => {
      if (node.type.name === BLOCK_NODES.table) {
        tables += 1;
        expect(node.attrs.styleComment).not.toBe(
          '<!-- table-style: zebra=on -->'
        );
      }
      return true;
    });
    expect(tables).toBeLessThanOrEqual(1);
  });

  it('keeps the comment as written when a cell is edited', () => {
    const editor = openTestEditor(note(`${STYLE}\n${BODY}`));
    caretIn(editor, '5', 1);
    type(editor, '!');
    expect(writtenTable(editor).style).toBe(STYLE);
    expect(writtenTable(editor).table?.rows[1][1]).toBe('5!');
  });

  it('shows the style as cell classes and roles', () => {
    const editor = openTestEditor(note(`${STYLE}\n${BODY}`));
    const cells = cellElements(editor);
    const isHeader = (cell: HTMLElement) =>
      cell.classList.contains(HEADER_CELL_CLASS);
    // Header row (on) and header column (on).
    expect(cells[0].map(isHeader)).toEqual([true, true, true]);
    expect(cells[1].map(isHeader)).toEqual([true, false, false]);
    expect(cells[1][0].getAttribute('role')).toBe('rowheader');
    expect(cells[0][0].getAttribute('role')).toBeNull();
    // Row 2 is blue (it wins over column 1's gray); column 1 is gray elsewhere.
    expect(cells[2].map(cell => cell.className)).toEqual(
      cells[2].map(() => expect.stringContaining(`${TINT_CLASS_PREFIX}blue`))
    );
    expect(cells[1][1].classList.contains(`${TINT_CLASS_PREFIX}gray`)).toBe(
      true
    );
    expect(cells[1][0].className).not.toContain(TINT_CLASS_PREFIX);
  });

  it('shows the first row as plain cells with the header row off', () => {
    const editor = openTestEditor(
      note(`<!-- table-style: header-row=off -->\n${BODY}`)
    );
    const cells = cellElements(editor);
    expect(cells[0][0].tagName).toBe('TH');
    expect(cells[0][0].classList.contains(HEADER_CELL_CLASS)).toBe(false);
    expect(cells[0][0].getAttribute('role')).toBe('cell');
  });
});

describe('header row and header column', () => {
  it('writes the switches that differ from the defaults, as undo steps', () => {
    const source = note(BODY);
    const editor = openTestEditor(source);
    run(editor, (state, position) =>
      setTableHeaderTransaction(state, position, TABLE_HEADERS.row, false)
    );
    expect(writtenTable(editor).style).toBe(
      '<!-- table-style: header-row=off -->'
    );
    // GFM still writes the first row as the header.
    expect(writtenTable(editor).table?.header).toEqual(['A', 'B', 'C']);
    run(editor, (state, position) =>
      setTableHeaderTransaction(state, position, TABLE_HEADERS.column, true)
    );
    expect(writtenTable(editor).style).toBe(
      '<!-- table-style: header-row=off header-column=on -->'
    );
    undo(editor);
    undo(editor);
    expect(markdownOf(editor)).toBe(source);
  });

  it('removes the comment when everything is back to the defaults', () => {
    const editor = openTestEditor(
      note(`<!-- table-style: header-column=on -->\n${BODY}`)
    );
    run(editor, (state, position) =>
      setTableHeaderTransaction(state, position, TABLE_HEADERS.column, false)
    );
    expect(markdownOf(editor)).toBe(note(BODY));
  });

  it('keeps the widths comment and the written order', () => {
    const editor = openTestEditor(note(`${STYLE}\n${WIDTHS}\n${BODY}`));
    run(editor, (state, position) =>
      setTableHeaderTransaction(state, position, TABLE_HEADERS.row, false)
    );
    const written = writtenTable(editor);
    expect(written.isStyleFirst).toBe(true);
    expect(written.widths).toBe(WIDTHS);
    expect(written.style).toBe(
      '<!-- table-style: header-row=off header-column=on row-colors=2:blue column-colors=1:gray -->'
    );
  });
});

describe('row and column tints', () => {
  it('sets and clears a row tint and a column tint', () => {
    const editor = openTestEditor(note(BODY));
    run(editor, (state, position) =>
      setTableRowTintTransaction(state, position, 1, 'red')
    );
    run(editor, (state, position) =>
      setTableColumnTintTransaction(state, position, 2, 'teal')
    );
    expect(writtenTable(editor).style).toBe(
      '<!-- table-style: row-colors=1:red column-colors=2:teal -->'
    );
    const cells = cellElements(editor);
    // Row tint over column tint where they cross.
    expect(cells[1][2].classList.contains(`${TINT_CLASS_PREFIX}red`)).toBe(
      true
    );
    expect(cells[2][2].classList.contains(`${TINT_CLASS_PREFIX}teal`)).toBe(
      true
    );
    run(editor, (state, position) =>
      setTableRowTintTransaction(state, position, 1, null)
    );
    run(editor, (state, position) =>
      setTableColumnTintTransaction(state, position, 2, null)
    );
    expect(markdownOf(editor)).toBe(note(BODY));
    undo(editor);
    expect(writtenTable(editor).style).toBe(
      '<!-- table-style: column-colors=2:teal -->'
    );
  });
});

describe('row actions', () => {
  const STYLED = `${WIDTHS}\n<!-- table-style: row-colors=1:red,2:blue column-colors=1:gray -->\n${BODY}`;

  it('inserts a row above and below, aligned, untinted, as one undo step', () => {
    const source = note(STYLED);
    const editor = openTestEditor(source);
    run(editor, (state, position) =>
      insertTableRowTransaction(state, position, 1, TABLE_SIDES.before)
    );
    let written = writtenTable(editor);
    expect(written.table?.rows).toEqual([
      ['', '', ''],
      ['1', '2', '3'],
      ['4', '5', '6']
    ]);
    expect(written.table?.alignments).toEqual([null, 'center', 'right']);
    // The tinted rows moved down with their rows.
    expect(written.style).toBe(
      '<!-- table-style: row-colors=2:red,3:blue column-colors=1:gray -->'
    );
    expect(written.widths).toBe(WIDTHS);
    const { selection } = editor.state;
    expect(selection.$head.parent.type.name).toBe(BLOCK_NODES.tableCell);
    undo(editor);
    expect(markdownOf(editor)).toBe(source);
    run(editor, (state, position) =>
      insertTableRowTransaction(state, position, 2, TABLE_SIDES.after)
    );
    written = writtenTable(editor);
    expect(written.table?.rows).toEqual([
      ['1', '2', '3'],
      ['4', '5', '6'],
      ['', '', '']
    ]);
    expect(written.style).toBe(
      '<!-- table-style: row-colors=1:red,2:blue column-colors=1:gray -->'
    );
  });

  it('inserting above the first row makes the new row the header', () => {
    const editor = openTestEditor(note(BODY));
    run(editor, (state, position) =>
      insertTableRowTransaction(state, position, 0, TABLE_SIDES.before)
    );
    expect(writtenTable(editor).table?.header).toEqual(['', '', '']);
    expect(writtenTable(editor).table?.rows[0]).toEqual(['A', 'B', 'C']);
    expect(cellTypes(editor)[0]).toEqual([
      BLOCK_NODES.tableHeader,
      BLOCK_NODES.tableHeader,
      BLOCK_NODES.tableHeader
    ]);
    expect(cellTypes(editor)[1][0]).toBe(BLOCK_NODES.tableCell);
  });

  it('duplicates a row with its cells and tint', () => {
    const editor = openTestEditor(note(STYLED));
    run(editor, (state, position) =>
      duplicateTableRowTransaction(state, position, 1)
    );
    const written = writtenTable(editor);
    expect(written.table?.rows).toEqual([
      ['1', '2', '3'],
      ['1', '2', '3'],
      ['4', '5', '6']
    ]);
    expect(written.style).toBe(
      '<!-- table-style: row-colors=1:red,2:red,3:blue column-colors=1:gray -->'
    );
  });

  it('clears a row and keeps its tint', () => {
    const editor = openTestEditor(note(STYLED));
    run(editor, (state, position) =>
      clearTableRowTransaction(state, position, 2)
    );
    const written = writtenTable(editor);
    expect(written.table?.rows).toEqual([
      ['1', '2', '3'],
      ['', '', '']
    ]);
    expect(written.style).toContain('row-colors=1:red,2:blue');
  });

  it('deletes a row; its tint goes and the next ones follow', () => {
    const source = note(STYLED);
    const editor = openTestEditor(source);
    run(editor, (state, position) =>
      deleteTableRowTransaction(state, position, 1)
    );
    const written = writtenTable(editor);
    expect(written.table?.rows).toEqual([['4', '5', '6']]);
    expect(written.style).toBe(
      '<!-- table-style: row-colors=1:blue column-colors=1:gray -->'
    );
    undo(editor);
    expect(markdownOf(editor)).toBe(source);
  });

  it('deleting the header row promotes the next row', () => {
    const editor = openTestEditor(note(BODY));
    run(editor, (state, position) =>
      deleteTableRowTransaction(state, position, 0)
    );
    const written = writtenTable(editor);
    expect(written.table?.header).toEqual(['1', '2', '3']);
    expect(written.table?.alignments).toEqual([null, 'center', 'right']);
    expect(cellTypes(editor)[0][0]).toBe(BLOCK_NODES.tableHeader);
  });

  it('deleting the only row deletes the table, as one undo step', () => {
    const source = note('| Only |\n| --- |');
    const editor = openTestEditor(source);
    run(editor, (state, position) =>
      deleteTableRowTransaction(state, position, 0)
    );
    expect(markdownOf(editor)).toBe('Intro\n\nOutro\n');
    undo(editor);
    expect(markdownOf(editor)).toBe(source);
  });

  it('moves a row with its tint (dragging a row handle)', () => {
    const editor = openTestEditor(note(STYLED));
    run(editor, (state, position) =>
      moveTableRowTransaction(state, position, 2, 0)
    );
    const written = writtenTable(editor);
    expect(written.table?.header).toEqual(['4', '5', '6']);
    expect(written.table?.rows).toEqual([
      ['A', 'B', 'C'],
      ['1', '2', '3']
    ]);
    expect(written.style).toBe(
      '<!-- table-style: row-colors=0:blue,2:red column-colors=1:gray -->'
    );
    expect(cellTypes(editor)[0][0]).toBe(BLOCK_NODES.tableHeader);
    expect(cellTypes(editor)[1][0]).toBe(BLOCK_NODES.tableCell);
  });
});

describe('column actions', () => {
  const STYLED = `${WIDTHS}\n<!-- table-style: header-column=on column-colors=0:gray,2:blue -->\n${BODY}`;

  it('inserts a column left and right: auto, untinted, unaligned', () => {
    const source = note(STYLED);
    const editor = openTestEditor(source);
    run(editor, (state, position) =>
      insertTableColumnTransaction(state, position, 1, TABLE_SIDES.before)
    );
    let written = writtenTable(editor);
    expect(written.table?.header).toEqual(['A', '', 'B', 'C']);
    expect(written.table?.alignments).toEqual([null, null, 'center', 'right']);
    expect(written.widths).toBe('<!-- table-widths: 100 auto auto 140 -->');
    expect(written.style).toBe(
      '<!-- table-style: header-column=on column-colors=0:gray,3:blue -->'
    );
    undo(editor);
    expect(markdownOf(editor)).toBe(source);
    run(editor, (state, position) =>
      insertTableColumnTransaction(state, position, 2, TABLE_SIDES.after)
    );
    written = writtenTable(editor);
    expect(written.table?.header).toEqual(['A', 'B', 'C', '']);
    expect(written.widths).toBe('<!-- table-widths: 100 auto 140 auto -->');
  });

  it('duplicates a column with its width, tint and alignment', () => {
    const editor = openTestEditor(note(STYLED));
    run(editor, (state, position) =>
      duplicateTableColumnTransaction(state, position, 2)
    );
    const written = writtenTable(editor);
    expect(written.table?.header).toEqual(['A', 'B', 'C', 'C']);
    expect(written.table?.rows[0]).toEqual(['1', '2', '3', '3']);
    expect(written.table?.alignments).toEqual([
      null,
      'center',
      'right',
      'right'
    ]);
    expect(written.widths).toBe('<!-- table-widths: 100 auto 140 140 -->');
    expect(written.style).toBe(
      '<!-- table-style: header-column=on column-colors=0:gray,2:blue,3:blue -->'
    );
  });

  it('clears a column and keeps its width and tint', () => {
    const editor = openTestEditor(note(STYLED));
    run(editor, (state, position) =>
      clearTableColumnTransaction(state, position, 0)
    );
    const written = writtenTable(editor);
    expect(written.table?.header).toEqual(['', 'B', 'C']);
    expect(written.table?.rows.map(row => row[0])).toEqual(['', '']);
    expect(written.widths).toBe(WIDTHS);
  });

  it('deletes a column with its width token and tint', () => {
    const source = note(STYLED);
    const editor = openTestEditor(source);
    run(editor, (state, position) =>
      deleteTableColumnTransaction(state, position, 0)
    );
    const written = writtenTable(editor);
    expect(written.table?.header).toEqual(['B', 'C']);
    expect(written.table?.alignments).toEqual(['center', 'right']);
    expect(written.widths).toBe('<!-- table-widths: auto 140 -->');
    expect(written.style).toBe(
      '<!-- table-style: header-column=on column-colors=1:blue -->'
    );
    undo(editor);
    expect(markdownOf(editor)).toBe(source);
  });

  it('deleting the only column deletes the table', () => {
    const editor = openTestEditor(note('| Only |\n| --- |\n| x |'));
    run(editor, (state, position) =>
      deleteTableColumnTransaction(state, position, 0)
    );
    expect(markdownOf(editor)).toBe('Intro\n\nOutro\n');
  });

  it('moves a column with its width, tint and alignment', () => {
    const editor = openTestEditor(note(STYLED));
    run(editor, (state, position) =>
      moveTableColumnTransaction(state, position, 2, 0)
    );
    const written = writtenTable(editor);
    expect(written.table?.header).toEqual(['C', 'A', 'B']);
    expect(written.table?.alignments).toEqual(['right', null, 'center']);
    expect(written.widths).toBe('<!-- table-widths: 140 100 auto -->');
    expect(written.style).toBe(
      '<!-- table-style: header-column=on column-colors=0:blue,1:gray -->'
    );
  });
});

describe('indices follow the rows Enter, Tab and the "+" bar add', () => {
  const TINTED = `<!-- table-style: row-colors=2:blue -->\n${BODY}`;

  function caretInLastCell(editor: Editor): void {
    const { node, position } = tableOf(editor.state.doc);
    let at = position + node.nodeSize - 1;
    at -= 1; // before the row's end
    at -= 1; // inside the last cell's end
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at))
    );
  }

  it('Tab in the last cell adds an untinted row; the tints stay', () => {
    const editor = openTestEditor(note(TINTED));
    caretInLastCell(editor);
    press(editor, 'Tab');
    const written = writtenTable(editor);
    expect(written.table?.rows).toHaveLength(3);
    expect(written.style).toBe('<!-- table-style: row-colors=2:blue -->');
    expect(tableOf(editor.state.doc).node.lastChild?.attrs.tint).toBeNull();
  });

  it('Enter in the last row adds a row, Enter again removes it', () => {
    const source = note(TINTED);
    const editor = openTestEditor(source);
    caretIn(editor, '6', 1);
    press(editor, 'Enter');
    expect(writtenTable(editor).table?.rows).toHaveLength(3);
    expect(writtenTable(editor).style).toBe(
      '<!-- table-style: row-colors=2:blue -->'
    );
    press(editor, 'Enter');
    expect(markdownOf(editor)).toBe(source);
  });

  it('the "+" bar adds an untinted row', () => {
    const editor = openTestEditor(note(TINTED));
    const bar = editor.view.dom.querySelector(`.${ADD_ROW_CLASS}`);
    bar?.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true })
    );
    expect(writtenTable(editor).table?.rows).toHaveLength(3);
    expect(writtenTable(editor).style).toBe(
      '<!-- table-style: row-colors=2:blue -->'
    );
  });
});

describe('header cells keep their type', () => {
  it('a header cell whose text is selected and deleted stays a header cell', () => {
    const editor = openTestEditor(note(BODY));
    selectText(editor, 'A');
    press(editor, 'Backspace');
    expect(cellTypes(editor)[0]).toEqual([
      BLOCK_NODES.tableHeader,
      BLOCK_NODES.tableHeader,
      BLOCK_NODES.tableHeader
    ]);
    expect(writtenTable(editor).table?.header).toEqual(['', 'B', 'C']);
  });

  it('a header cell replaced by a body cell (a DOM edit) is retyped at once', () => {
    const editor = openTestEditor(note(BODY));
    const { node, position } = tableOf(editor.state.doc);
    const cellPosition = position + 2;
    const cell = node.firstChild?.firstChild;
    if (!cell) {
      throw new Error('No cell');
    }
    editor.view.dispatch(
      editor.state.tr.replaceWith(
        cellPosition,
        cellPosition + cell.nodeSize,
        editor.schema.nodes[BLOCK_NODES.tableCell].create(cell.attrs)
      )
    );
    expect(cellTypes(editor)[0][0]).toBe(BLOCK_NODES.tableHeader);
    expect(cellElements(editor)[0][0].tagName).toBe('TH');
    // One undo step brings the text back, as a header cell.
    undo(editor);
    expect(markdownOf(editor)).toBe(note(BODY));
    expect(cellTypes(editor)[0][0]).toBe(BLOCK_NODES.tableHeader);
  });

  it('a body cell in the first row is retyped too', () => {
    const editor = openTestEditor(note(BODY));
    const { node, position } = tableOf(editor.state.doc);
    const second = node.child(1);
    // The second row moved to the top as is (its cells are body cells).
    editor.view.dispatch(
      editor.state.tr
        .delete(
          position + 1 + node.child(0).nodeSize,
          position + 1 + node.child(0).nodeSize + second.nodeSize
        )
        .insert(position + 1, second)
    );
    expect(cellTypes(editor)[0]).toEqual([
      BLOCK_NODES.tableHeader,
      BLOCK_NODES.tableHeader,
      BLOCK_NODES.tableHeader
    ]);
    expect(cellTypes(editor)[1][0]).toBe(BLOCK_NODES.tableCell);
  });
});
