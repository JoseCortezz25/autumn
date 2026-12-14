// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/core';
import { getSchema } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { noteMessages } from '../messages';
import {
  caretIn,
  destroyTestEditors,
  fixedOriginAt,
  markdownOf,
  nextFrame,
  openTestEditor,
  pointer,
  press,
  setRect,
  testRuntime
} from './block-editor-test-harness';
import { stubResizeObserver } from './resize-observer-stub';
import type { BlockEditorRuntime } from './extensions/block-editor-runtime';
import { createBlockEditorExtensions } from './extensions/block-editor-extensions';
import { BLOCK_NODES } from './extensions/block-schema';
import { fitTableToWidth } from './extensions/table-column-resize';
import {
  TABLE_HANDLE_CLASS,
  TABLE_MENU_KEYS,
  TABLE_OUTLINE_CLASS,
  closeTableMenu,
  openTableMenuLine,
  tableHandlePill
} from './extensions/table-handles';
import type { TableMenuRequest } from './extensions/table-handles';
import { TABLE_AXES } from './extensions/table-structure';
import { loadBlockDocument } from './markdown/block-document';
import {
  replaceTableWithDatabaseTransaction,
  tableCellPlainText,
  tableDatabaseSource
} from './table-database';

/**
 * The row and column handles (⋮⋮ pills) of a block editor table: shown for
 * the hovered cell, opening the row / column menu from a click or the menu
 * keys, outlining the line whose menu is open, and moving rows and columns
 * by drag; plus Fit to width and Turn into database.
 */

const schema = getSchema(createBlockEditorExtensions());

afterEach(() => {
  destroyTestEditors();
  vi.unstubAllGlobals();
});

const BODY = '| A | B | C |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |';
const NOTE = `Intro\n\n${BODY}\n\nOutro\n`;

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

const tableMenu = noteMessages.formatting.tableMenu;

function openEditor(markdown = NOTE): {
  editor: Editor;
  requests: TableMenuRequest[];
  closes: number[];
} {
  const requests: TableMenuRequest[] = [];
  const closes: number[] = [];
  const runtime: BlockEditorRuntime = testRuntime({
    tableHandleLabels: {
      row: tableMenu.rowHandle,
      rowTitle: tableMenu.rowHandleTitle('⌥⌘R'),
      rowShortcut: 'Meta+Alt+R',
      column: tableMenu.columnHandle,
      columnTitle: tableMenu.columnHandleTitle('⌥⌘C'),
      columnShortcut: 'Meta+Alt+C'
    },
    onTableMenuRequest: request => {
      if (request) {
        requests.push(request);
      } else {
        closes.push(requests.length);
      }
    }
  });
  return { editor: openTestEditor(markdown, { runtime }), requests, closes };
}

/** Row elements and their cells: rows 30 px tall from y = 100, columns 100 px wide from x = 200. */
function layOutTable(editor: Editor): HTMLElement[][] {
  const box = editor.view.dom.querySelector<HTMLElement>('.cm-lp-table');
  const table = box?.querySelector('table');
  if (!box || !table) {
    throw new Error('No table');
  }
  const rows = [...table.querySelectorAll('tr')];
  setRect(box, {
    top: 94,
    bottom: 200 + 30 * rows.length,
    left: 200,
    right: 800
  });
  setRect(table, {
    top: 100,
    bottom: 100 + 30 * rows.length,
    left: 200,
    right: 500
  });
  return rows.map((row, rowIndex) => {
    const top = 100 + 30 * rowIndex;
    setRect(row, { top, bottom: top + 30, left: 200, right: 500 });
    return [...row.children].map((cell, column) => {
      const left = 200 + 100 * column;
      setRect(cell, { top, bottom: top + 30, left, right: left + 100 });
      return cell as HTMLElement;
    });
  });
}

async function hoverCell(cell: HTMLElement): Promise<void> {
  cell.dispatchEvent(
    new MouseEvent('mousemove', {
      clientX: cell.getBoundingClientRect().left + 10,
      clientY: cell.getBoundingClientRect().top + 10,
      bubbles: true
    })
  );
  await nextFrame();
}

function pills(editor: Editor): {
  row: HTMLButtonElement;
  column: HTMLButtonElement;
} {
  const row = tableHandlePill(editor.view, TABLE_AXES.row);
  const column = tableHandlePill(editor.view, TABLE_AXES.column);
  if (!row || !column) {
    throw new Error('No pills');
  }
  return { row, column };
}

function outline(editor: Editor): HTMLElement {
  const element = editor.view.dom.parentElement?.querySelector<HTMLElement>(
    `.${TABLE_OUTLINE_CLASS}`
  );
  if (!element) {
    throw new Error('No outline');
  }
  return element;
}

describe('row and column handles', () => {
  it('are hidden until a cell is hovered, then show on its row and column', async () => {
    const { editor } = openEditor();
    const cells = layOutTable(editor);
    const { row, column } = pills(editor);
    expect(row.hidden).toBe(true);
    expect(column.hidden).toBe(true);
    await hoverCell(cells[2][1]);
    expect(row.hidden).toBe(false);
    expect(column.hidden).toBe(false);
    // Centred on row 2's left edge and on column 1's top edge.
    expect(row.style.top).toBe(`${160 + 15 - 10}px`);
    expect(row.style.left).toBe(`${200 - 6}px`);
    expect(column.style.left).toBe(`${350 - 10}px`);
    expect(column.style.top).toBe(`${100 - 6}px`);
  });

  it('have names, tooltips with the menu keys, and no Tab stops', async () => {
    const { editor } = openEditor();
    await hoverCell(layOutTable(editor)[1][0]);
    const { row, column } = pills(editor);
    expect(row.classList.contains(TABLE_HANDLE_CLASS)).toBe(true);
    expect(row.getAttribute('aria-label')).toBe('Row options');
    expect(row.title).toBe(
      'Drag to move the row\nClick or press ⌥⌘R to open the menu'
    );
    expect(row.getAttribute('aria-keyshortcuts')).toBe('Meta+Alt+R');
    expect(row.getAttribute('aria-haspopup')).toBe('menu');
    expect(column.getAttribute('aria-label')).toBe('Column options');
    expect(column.title).toContain('⌥⌘C');
    expect(row.tabIndex).toBe(-1);
    expect(column.tabIndex).toBe(-1);
  });

  it('a click opens the row menu under the pill and outlines the row', async () => {
    const { editor, requests } = openEditor();
    const cells = layOutTable(editor);
    await hoverCell(cells[2][1]);
    const { row, column } = pills(editor);
    const press = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true
    });
    row.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    row.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true })
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      axis: TABLE_AXES.row,
      index: 2,
      tablePosition: tableOf(editor.state.doc).position
    });
    expect(requests[0].anchor).toBe(row);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    expect(column.hidden).toBe(true);
    expect(outline(editor).hidden).toBe(false);
    expect(outline(editor).style.top).toBe('160px');
    expect(outline(editor).style.height).toBe('30px');
    // Hovering another row leaves the open menu's pill where it is.
    await hoverCell(cells[1][0]);
    expect(row.style.top).toBe(`${160 + 15 - 10}px`);
    closeTableMenu(editor.view);
    expect(openTableMenuLine(editor.state)).toBeNull();
    expect(outline(editor).hidden).toBe(true);
    expect(row.getAttribute('aria-expanded')).toBe('false');
  });

  it('a second click on the open menu’s pill closes it', async () => {
    const { editor, requests, closes } = openEditor();
    await hoverCell(layOutTable(editor)[1][1]);
    const { row } = pills(editor);
    row.click();
    expect(requests).toHaveLength(1);
    row.click();
    expect(closes).toEqual([1]);
    expect(openTableMenuLine(editor.state)).toBeNull();
    expect(outline(editor).hidden).toBe(true);
  });

  it('the pills stop following a pointer that leaves the window', async () => {
    const { editor } = openEditor();
    await hoverCell(layOutTable(editor)[1][1]);
    expect(pills(editor).row.hidden).toBe(false);
    document.dispatchEvent(
      new MouseEvent('mouseout', { bubbles: true, relatedTarget: null })
    );
    await nextFrame();
    expect(pills(editor).row.hidden).toBe(true);
  });

  it('a click on the column pill outlines the column', async () => {
    const { editor, requests } = openEditor();
    const cells = layOutTable(editor);
    await hoverCell(cells[1][2]);
    pills(editor).column.click();
    expect(requests[0]).toMatchObject({ axis: TABLE_AXES.column, index: 2 });
    expect(outline(editor).style.left).toBe('400px');
    expect(outline(editor).style.top).toBe('100px');
    expect(outline(editor).style.height).toBe('90px');
  });

  it.each([
    [TABLE_AXES.row, 'r', 1],
    [TABLE_AXES.column, 'c', 2]
  ] as const)(
    'the %s menu key opens that menu for the caret’s cell',
    (axis, key, index) => {
      const { editor, requests } = openEditor();
      layOutTable(editor);
      caretIn(editor, '3', 1);
      expect(press(editor, key, { isMod: true, isAlt: true })).toBe(true);
      expect(requests).toHaveLength(1);
      expect(requests[0]).toMatchObject({ axis, index });
      expect(requests[0].anchor).toBe(pills(editor)[axis]);
      expect(openTableMenuLine(editor.state)).toMatchObject({ axis, index });
    }
  );

  it('the menu keys do nothing outside a table', () => {
    const { editor, requests } = openEditor();
    caretIn(editor, 'Intro', 1);
    expect(press(editor, 'r', { isMod: true, isAlt: true })).toBe(false);
    expect(requests).toHaveLength(0);
    expect(TABLE_MENU_KEYS).toEqual({ row: 'Mod-Alt-r', column: 'Mod-Alt-c' });
  });

  it('are never shown in a read-only editor', async () => {
    const { editor } = openEditor();
    const cells = layOutTable(editor);
    editor.setEditable(false);
    await hoverCell(cells[1][1]);
    expect(pills(editor).row.hidden).toBe(true);
  });
});

describe('keeping the pills on their table', () => {
  it('shifts fixed coordinates when an ancestor is their origin', async () => {
    const { editor } = openEditor();
    const cells = layOutTable(editor);
    fixedOriginAt(editor, { top: 40, left: 272 });
    await hoverCell(cells[2][1]);
    const { row, column } = pills(editor);
    expect(row.style.top).toBe(`${160 + 15 - 10 - 40}px`);
    expect(row.style.left).toBe(`${200 - 6 - 272}px`);
    expect(column.style.top).toBe(`${100 - 6 - 40}px`);
    expect(column.style.left).toBe(`${350 - 10 - 272}px`);
    row.click();
    expect(outline(editor).style.top).toBe('120px');
    expect(outline(editor).style.left).toBe('-72px');
    expect(outline(editor).style.width).toBe('300px');
    expect(outline(editor).style.height).toBe('30px');
    closeTableMenu(editor.view);
    row.dispatchEvent(pointer('pointerdown', 194, 175));
    document.dispatchEvent(pointer('pointermove', 194, 105));
    const dropLine = editor.view.dom.parentElement?.querySelector<HTMLElement>(
      '.block-editor__table-drop'
    );
    expect(dropLine?.hidden).toBe(false);
    expect(dropLine?.style.top).toBe('59px');
    expect(dropLine?.style.left).toBe('-72px');
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    );
  });

  it('follows the table when the page changes width, until the editor closes', async () => {
    const observers = stubResizeObserver();
    const { editor } = openEditor();
    const cells = layOutTable(editor);
    await hoverCell(cells[1][0]);
    const { row } = pills(editor);
    expect(row.style.left).toBe('194px');
    const box = editor.view.dom.querySelector('.cm-lp-table');
    const table = box?.querySelector('table');
    if (!box || !table) {
      throw new Error('No table');
    }
    setRect(box, { top: 94, bottom: 200, left: 60, right: 900 });
    setRect(table, { top: 100, bottom: 190, left: 60, right: 360 });
    observers.resize(editor.view.dom);
    await nextFrame();
    expect(row.style.left).toBe('54px');
    const { dom } = editor.view;
    destroyTestEditors();
    expect(observers.isObserved(dom)).toBe(false);
  });

  it('hides the caret’s pills when the focus leaves the editor', async () => {
    const { editor } = openEditor();
    layOutTable(editor);
    editor.view.focus();
    caretIn(editor, '3', 1);
    await nextFrame();
    const { row, column } = pills(editor);
    expect(row.hidden).toBe(false);
    expect(column.hidden).toBe(false);
    editor.view.dom.blur();
    await nextFrame();
    expect(row.hidden).toBe(true);
    expect(column.hidden).toBe(true);
  });
});

describe('dragging a handle', () => {
  it('moves a row to where it is dropped, as one undo step', async () => {
    const { editor, requests } = openEditor();
    const cells = layOutTable(editor);
    await hoverCell(cells[2][0]);
    const { row } = pills(editor);
    row.dispatchEvent(pointer('pointerdown', 194, 175));
    document.dispatchEvent(pointer('pointermove', 194, 140));
    document.dispatchEvent(pointer('pointermove', 194, 105));
    document.dispatchEvent(pointer('pointerup', 194, 105));
    row.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true })
    );
    expect(requests).toHaveLength(0);
    expect(markdownOf(editor)).toBe(
      'Intro\n\n| 4 | 5 | 6 |\n| --- | --- | --- |\n| A | B | C |\n| 1 | 2 | 3 |\n\nOutro\n'
    );
    press(editor, 'z', { isMod: true });
    expect(markdownOf(editor)).toBe(NOTE);
  });

  it('moves a column; Escape cancels a drag', async () => {
    const { editor } = openEditor();
    const cells = layOutTable(editor);
    await hoverCell(cells[1][0]);
    const { column } = pills(editor);
    column.dispatchEvent(pointer('pointerdown', 250, 94));
    document.dispatchEvent(pointer('pointermove', 420, 94));
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    );
    document.dispatchEvent(pointer('pointerup', 420, 94));
    expect(markdownOf(editor)).toBe(NOTE);
    await hoverCell(cells[1][0]);
    column.dispatchEvent(pointer('pointerdown', 250, 94));
    document.dispatchEvent(pointer('pointermove', 470, 94));
    document.dispatchEvent(pointer('pointerup', 470, 94));
    expect(markdownOf(editor)).toBe(
      'Intro\n\n| B | C | A |\n| --- | --- | --- |\n| 2 | 3 | 1 |\n| 5 | 6 | 4 |\n\nOutro\n'
    );
  });
});

describe('Fit to width', () => {
  it('fills the column the table sits in, in proportion to the rendered widths', () => {
    const { editor } = openEditor();
    const box = editor.view.dom.querySelector<HTMLElement>('.cm-lp-table');
    const header = box?.querySelector('tr');
    if (!box || !box.parentElement || !header) {
      throw new Error('No table');
    }
    Object.defineProperty(box.parentElement, 'clientWidth', {
      configurable: true,
      value: 700
    });
    [100, 200, 100].reduce((left, width, index) => {
      const cell = header.children[index];
      setRect(cell, { top: 0, bottom: 30, left, right: left + width });
      return left + width;
    }, 0);
    expect(
      fitTableToWidth(editor.view, tableOf(editor.state.doc).position)
    ).toBe(true);
    expect(markdownOf(editor)).toBe(
      `Intro\n\n<!-- table-widths: 175 350 175 -->\n${BODY}\n\nOutro\n`
    );
    press(editor, 'z', { isMod: true });
    expect(markdownOf(editor)).toBe(NOTE);
  });
});

describe('Turn into database', () => {
  const FORMATTED =
    '| **Name** | Owner | |\n| --- | --- | --- |\n| [[Plan\\|The plan]] | *Ana* | https://example.com/a |\n|  | `x` | y |';

  function tableNode(markdown: string): ProseMirrorNode {
    const loaded = loadBlockDocument(markdown, schema);
    const json = loaded.content.find(node => node.type === BLOCK_NODES.table);
    if (!json) {
      throw new Error('No table');
    }
    return schema.nodeFromJSON(json);
  }

  const columnName = (column: number) => `Column ${column}`;

  it('maps the first column to titles and the others to text columns', () => {
    const table = tableNode(`${FORMATTED}\n`);
    expect(tableDatabaseSource(table, columnName)).toEqual({
      columns: ['Owner', 'Column 3'],
      rows: [
        { title: 'The plan', values: ['Ana', 'https://example.com/a'] },
        { title: '', values: ['x', 'y'] }
      ]
    });
  });

  it('with the header row off, every row is data and columns are numbered', () => {
    const table = tableNode(
      `<!-- table-style: header-row=off -->\n${FORMATTED}\n`
    );
    const source = tableDatabaseSource(table, columnName);
    expect(source.columns).toEqual(['Column 2', 'Column 3']);
    expect(source.rows[0]).toEqual({ title: 'Name', values: ['Owner', ''] });
    expect(source.rows).toHaveLength(3);
  });

  it('reads cells as plain text', () => {
    const table = tableNode(`${FORMATTED}\n`);
    const cell = table.child(1).child(2);
    expect(tableCellPlainText(cell)).toBe('https://example.com/a');
  });

  it('replaces the table and its comments with the database block, as one undo step', () => {
    const source = `Intro\n\n<!-- table-style: header-column=on -->\n${BODY}\n\nOutro\n`;
    const { editor } = openEditor(source);
    const fence =
      '```autumn-database\n0e8400e2-9b1d-41d4-a716-446655440000\n```';
    const transaction = replaceTableWithDatabaseTransaction(
      editor.state,
      tableOf(editor.state.doc).position,
      fence
    );
    if (!transaction) {
      throw new Error('No transaction');
    }
    editor.view.dispatch(transaction);
    expect(markdownOf(editor)).toBe(`Intro\n\n${fence}\n\nOutro\n`);
    press(editor, 'z', { isMod: true });
    expect(markdownOf(editor)).toBe(source);
  });

  it('is a no-op where there is no table', () => {
    const { editor } = openEditor();
    expect(
      replaceTableWithDatabaseTransaction(editor.state, 0, 'x')
    ).toBeNull();
  });
});
