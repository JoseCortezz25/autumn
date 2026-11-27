// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import type { Editor, JSONContent } from '@tiptap/core';
import { getSchema } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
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
import { isSelectionInTable } from './extensions/table-node';
import {
  BLOCK_ORIGINS,
  isBlockEditorSafe,
  loadBlockDocument
} from './markdown/block-document';

/**
 * Tables as real ProseMirror tables: cells hold inline Markdown (marks,
 * links, wiki-links), an untouched table is written back as written, an
 * edited one is regenerated (P-TBL-09), and the cell keys (Tab, Enter,
 * arrows, Backspace, paste) behave as `table-node.ts` describes.
 */

const schema = getSchema(createBlockEditorExtensions());

afterEach(destroyTestEditors);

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

/** Puts the caret at the start or end of cell `row`, `column` (row 0: header). */
function caretInCell(
  editor: Editor,
  row: number,
  column: number,
  at: 'start' | 'end' = 'end'
): void {
  const { node, position } = tableOf(editor.state.doc);
  let cellPosition = position + 1;
  for (let index = 0; index < row; index += 1) {
    cellPosition += node.child(index).nodeSize;
  }
  const cells = node.child(row);
  cellPosition += 1;
  for (let index = 0; index < column; index += 1) {
    cellPosition += cells.child(index).nodeSize;
  }
  const cell = cells.child(column);
  const caret =
    at === 'start' ? cellPosition + 1 : cellPosition + 1 + cell.content.size;
  editor.view.dispatch(
    editor.state.tr.setSelection(TextSelection.create(editor.state.doc, caret))
  );
}

/** Where the caret is: its cell (row, column) and offset, or `null` outside cells. */
function caretCell(
  editor: Editor
): { row: number; column: number; offset: number } | null {
  const { $head } = editor.state.selection;
  const name = $head.parent.type.name;
  if (name !== BLOCK_NODES.tableCell && name !== BLOCK_NODES.tableHeader) {
    return null;
  }
  return {
    row: $head.index($head.depth - 2),
    column: $head.index($head.depth - 1),
    offset: $head.parentOffset
  };
}

/** JSON of the cells of the first table, by row. */
function cellsJson(markdown: string): JSONContent[][] {
  const loaded = loadBlockDocument(markdown, schema);
  const table = loaded.content.find(node => node.type === BLOCK_NODES.table);
  return (table?.content ?? []).map(row => row.content ?? []);
}

function paste(editor: Editor, text: string): void {
  const transfer = new DataTransfer();
  transfer.setData('text/plain', text);
  editor.view.dom.dispatchEvent(
    new ClipboardEvent('paste', {
      clipboardData: transfer,
      bubbles: true,
      cancelable: true
    })
  );
}

const TABLE = '| A | B |\n| :-- | --: |\n| 1 | 2 |\n';

describe('table Markdown (P-TBL-01/02/09)', () => {
  it('loads cells as inline content, like a paragraph', () => {
    const [header, row] = cellsJson(
      '| **b** _i_ | `c` ==h== =={green}g== ++u++ ~~s~~ |\n| :-: | --- |\n| [t](https://a.b) | [[Plan\\|the plan]] |\n'
    );
    expect(header[0]).toMatchObject({
      type: BLOCK_NODES.tableHeader,
      attrs: { align: 'center' }
    });
    expect(header[0].content?.[0]).toMatchObject({
      text: 'b',
      marks: [{ type: 'bold' }]
    });
    expect(header[1].content?.map(node => node.marks?.[0]?.type)).toEqual([
      'code',
      undefined,
      'highlight',
      undefined,
      'highlight',
      undefined,
      'underline',
      undefined,
      'strike'
    ]);
    expect(row[0].content?.[0]).toMatchObject({
      text: 't',
      marks: [{ type: 'link', attrs: { href: 'https://a.b' } }]
    });
    expect(row[1].content?.[0]).toMatchObject({
      type: BLOCK_NODES.wikilink,
      attrs: { target: 'Plan', alias: 'the plan' }
    });
  });

  it('reads escaped pipes in text, inline code and wiki-links', () => {
    const [, row] = cellsJson(
      '| a | b | c |\n| --- | --- | --- |\n| x \\| y | `p \\| q` | [[Note\\|alias]] |\n'
    );
    expect(row[0].content).toEqual([{ type: 'text', text: 'x | y' }]);
    expect(row[1].content?.[0]).toMatchObject({
      text: 'p | q',
      marks: [{ type: 'code' }]
    });
    expect(row[2].content?.[0]).toMatchObject({
      type: BLOCK_NODES.wikilink,
      attrs: { target: 'Note', alias: 'alias' }
    });
  });

  it('keeps what a cell cannot hold as literal text', () => {
    const source =
      '| # h | - item | ![a](https://x.y/a.png) | 1. x | ***both*** |\n| - | - | - | - | - |\n';
    const [header] = cellsJson(source);
    expect(header.map(cell => cell.content?.[0]?.text)).toEqual([
      '# h',
      '- item',
      '![a](https://x.y/a.png)',
      '1. x',
      expect.any(String)
    ]);
    expect(isBlockEditorSafe(source, schema)).toBe(true);
    expect(markdownOf(openTestEditor(source))).toBe(source);
  });

  it('keeps a table with HTML in a cell as Markdown source', () => {
    const source = '| <b>x</b> |\n| - |\n';
    expect(loadBlockDocument(source, schema).origins).toEqual([
      BLOCK_ORIGINS.fallback
    ]);
    expect(markdownOf(openTestEditor(source))).toBe(source);
  });

  it('pads short rows and keeps empty cells in their column', () => {
    const [, short, empty] = cellsJson(
      '| a | b | c |\n| - | - | - |\n| only |\n| x |  | z |\n'
    );
    expect(short).toHaveLength(3);
    expect(empty.map(cell => cell.content?.[0]?.text ?? '')).toEqual([
      'x',
      '',
      'z'
    ]);
  });

  it.each([
    [
      'aligned',
      '| Left | Center | Right |\n| :--- | :----: | ----: |\n| a    |   b    |     c |\n'
    ],
    ['compact', '|Compact|Table|\n|-|:-:|\n|1|2|\n'],
    ['no outer pipes', 'a | b\n--- | ---\nx | y\n'],
    ['ragged', '| a | b |\n| --- | --- |\n| one |\n| x | y | z |\n'],
    ['escaped', '| a \\| b | `c \\| d` |\n| --- | --- |\n| [[N\\|x]] | |\n']
  ])('writes an untouched %s table back as written', (_, source) => {
    const loaded = loadBlockDocument(source, schema);
    expect(loaded.origins).toEqual([BLOCK_ORIGINS.native]);
    expect(markdownOf(openTestEditor(source))).toBe(source);
  });

  it('regenerates an edited table, each cell as its inline Markdown', () => {
    const source = '|Name|Link|\n|:-|-:|\n|**b**|[[N\\|x]]|\n|`a\\|b`|  |\n';
    const editor = openTestEditor(source);
    caretIn(editor, 'b', 1);
    type(editor, '!');
    expect(markdownOf(editor)).toBe(
      '| Name | Link |\n| :--- | ---: |\n| **b!** | [[N\\|x]] |\n| `a\\|b` |  |\n'
    );
    editor.commands.undo();
    expect(markdownOf(editor)).toBe(source);
  });

  it('a pipe typed in a cell is written escaped', () => {
    const editor = openTestEditor(TABLE);
    caretIn(editor, '1', 1);
    type(editor, '|x');
    expect(markdownOf(editor)).toBe(
      '| A | B |\n| :--- | ---: |\n| 1\\|x | 2 |\n'
    );
  });

  it('shows the alignment with the Live classes, spellcheck off', () => {
    const editor = openTestEditor(TABLE);
    const cells = editor.view.dom.querySelectorAll('.cm-lp-table td');
    expect(cells[0].className).toContain('cm-lp-align-left');
    expect(cells[1].className).toContain('cm-lp-align-right');
    expect(cells[0].getAttribute('spellcheck')).toBe('false');
  });
});

describe('formatting in a cell', () => {
  it('applies the mark shortcuts and writes them in the cell', () => {
    const editor = openTestEditor('| word | other |\n| --- | --- |\n');
    selectText(editor, 'word');
    expect(isSelectionInTable(editor.state)).toBe(true);
    press(editor, 'b', { isMod: true });
    press(editor, 'u', { isMod: true });
    selectText(editor, 'other');
    press(editor, 'h', { isMod: true, isShift: true });
    expect(markdownOf(editor)).toBe(
      '| **++word++** | ==other== |\n| --- | --- |\n'
    );
  });

  it('block shortcuts do nothing in a cell', () => {
    const editor = openTestEditor(TABLE);
    caretIn(editor, '1', 1);
    for (const [key, isShift, isAlt] of [
      ['1', false, true],
      ['8', true, false],
      ['9', true, false],
      ['.', true, false],
      ['Enter', false, false]
    ] as const) {
      expect(press(editor, key, { isMod: true, isShift, isAlt })).toBe(true);
    }
    expect(markdownOf(editor)).toBe(TABLE);
  });

  it('typed Markdown marks become formatting; a typed rule stays text', () => {
    const editor = openTestEditor('| a |\n| --- |\n| x |\n');
    caretIn(editor, 'x', 1);
    type(editor, ' **bold** ');
    const editedRow = tableOf(editor.state.doc).node.child(1).child(0);
    expect(editedRow.child(1).marks.map(mark => mark.type.name)).toEqual([
      'bold'
    ]);
    caretInCell(editor, 0, 0, 'start');
    editor.view.dispatch(
      editor.state.tr.delete(
        editor.state.selection.from,
        editor.state.selection.from + 1
      )
    );
    type(editor, '---');
    expect(markdownOf(editor)).toBe('| --- |\n| --- |\n| x **bold**  |\n');
  });

  it.each([
    ['heading', '# h'],
    ['list', '- a'],
    ['numbered list', '1. b'],
    ['task', '[ ] c'],
    ['quote', '> d'],
    ['code fence', '```'],
    ['rule', '___ ']
  ])('typed %s syntax at a cell start stays text', (_, typed) => {
    const editor = openTestEditor('| a |\n| --- |\n|  |\n');
    caretInCell(editor, 1, 0, 'start');
    type(editor, typed);
    const { node } = tableOf(editor.state.doc);
    expect(editor.state.doc.childCount).toBe(1);
    expect(node.child(1).child(0).textContent).toBe(typed);
  });
});

describe('cell keys (P-TBL-05/06)', () => {
  const NOTE = `Before\n\n${TABLE}\nAfter\n`;

  it('Tab and Shift+Tab move through the cells in reading order', () => {
    const editor = openTestEditor(NOTE);
    caretInCell(editor, 0, 0, 'start');
    const visited = [caretCell(editor)];
    for (let step = 0; step < 3; step += 1) {
      expect(press(editor, 'Tab')).toBe(true);
      visited.push(caretCell(editor));
    }
    expect(visited).toEqual([
      { row: 0, column: 0, offset: 0 },
      { row: 0, column: 1, offset: 1 },
      { row: 1, column: 0, offset: 1 },
      { row: 1, column: 1, offset: 1 }
    ]);
    press(editor, 'Tab', { isShift: true });
    expect(caretCell(editor)).toEqual({ row: 1, column: 0, offset: 1 });
    expect(markdownOf(editor)).toBe(NOTE);
  });

  it('Tab past the last cell and Shift+Tab before the first leave the table', () => {
    const editor = openTestEditor(NOTE);
    caretInCell(editor, 1, 1);
    press(editor, 'Tab');
    expect(caretCell(editor)).toBeNull();
    expect(editor.state.selection.$head.parent.textContent).toBe('After');
    caretInCell(editor, 0, 0);
    press(editor, 'Tab', { isShift: true });
    expect(caretCell(editor)).toBeNull();
    expect(editor.state.selection.$head.parent.textContent).toBe('Before');
    expect(markdownOf(editor)).toBe(NOTE);
  });

  it('Enter moves to the cell below, then leaves the table', () => {
    const editor = openTestEditor(NOTE);
    caretInCell(editor, 0, 1, 'start');
    press(editor, 'Enter');
    expect(caretCell(editor)).toEqual({ row: 1, column: 1, offset: 1 });
    press(editor, 'Enter');
    expect(editor.state.selection.$head.parent.textContent).toBe('After');
    expect(markdownOf(editor)).toBe(NOTE);
  });

  it('Enter in the last row of a final table opens an empty line after it', () => {
    const editor = openTestEditor(TABLE);
    caretInCell(editor, 1, 0);
    press(editor, 'Enter');
    expect(caretCell(editor)).toBeNull();
    type(editor, 'next');
    expect(markdownOf(editor)).toBe(`${TABLE}\nnext\n`);
  });

  it('Shift+Enter and ⌘Enter never break a cell', () => {
    const editor = openTestEditor(TABLE);
    caretIn(editor, '1', 1);
    expect(press(editor, 'Enter', { isShift: true })).toBe(true);
    expect(press(editor, 'Enter', { isMod: true })).toBe(true);
    expect(markdownOf(editor)).toBe(TABLE);
  });

  it('Backspace at a cell start and Delete at its end do nothing', () => {
    const editor = openTestEditor(TABLE);
    caretInCell(editor, 1, 1, 'start');
    expect(press(editor, 'Backspace')).toBe(true);
    caretInCell(editor, 1, 0, 'end');
    expect(press(editor, 'Delete')).toBe(true);
    expect(markdownOf(editor)).toBe(TABLE);
    expect(press(editor, 'Backspace')).toBe(false);
  });

  it('ArrowRight at a cell end and ArrowLeft at its start cross to the next cell', () => {
    const editor = openTestEditor(NOTE);
    caretInCell(editor, 0, 0, 'end');
    press(editor, 'ArrowRight');
    expect(caretCell(editor)).toEqual({ row: 0, column: 1, offset: 0 });
    press(editor, 'ArrowLeft');
    expect(caretCell(editor)).toEqual({ row: 0, column: 0, offset: 1 });
    caretInCell(editor, 1, 1, 'end');
    press(editor, 'ArrowRight');
    expect(editor.state.selection.$head.parent.textContent).toBe('After');
  });

  it('pastes one line into a cell, read as inline Markdown', () => {
    const editor = openTestEditor(TABLE);
    caretIn(editor, '2', 1);
    paste(editor, ' **x**\nand\r\n[[Plan]]');
    expect(markdownOf(editor)).toBe(
      '| A | B |\n| :--- | ---: |\n| 1 | 2 **x** and [[Plan]] |\n'
    );
    expect(tableOf(editor.state.doc).node.childCount).toBe(2);
  });
});

describe('the table as a block (P-TBL-12, P-SL-13)', () => {
  it('copies text from a cell as inline Markdown, not as a table', () => {
    const editor = openTestEditor('| **bold** x |\n| --- |\n');
    selectText(editor, 'bold');
    const slice = editor.state.selection.content();
    let copied = slice;
    editor.view.someProp('transformCopied', transform => {
      copied = transform(copied, editor.view);
    });
    expect(copied.openStart).toBe(0);
    expect(copied.content.firstChild?.isInline).toBe(true);
  });
});
