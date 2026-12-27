// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseDto, DatabaseRowDto } from '../api/database.contracts';
import {
  EMPTY_VIEW,
  TITLE_COLUMN_WIDTH_KEY,
  withColumnHidden,
  withColumnWidth
} from '../model/database-view';
import { useDatabaseActions } from './use-database-actions';
import type { DatabaseActions } from './use-database-actions';
import * as client from '../api/database-client';
import * as noteClient from '@/features/notes/api/note-client';
import { databaseMessages } from '../messages';

vi.mock('../api/database-client', () => ({
  addDatabaseColumn: vi.fn(),
  changeDatabaseColumnType: vi.fn(),
  createDatabaseRow: vi.fn(),
  deleteDatabase: vi.fn(),
  deleteDatabaseColumn: vi.fn(),
  deleteDatabaseRows: vi.fn(),
  duplicateDatabaseRows: vi.fn(),
  moveRowToDatabase: vi.fn(),
  renameDatabase: vi.fn(),
  renameDatabaseColumn: vi.fn(),
  renameDatabaseRow: vi.fn(),
  renameDatabaseSelectOption: vi.fn(),
  reorderDatabaseColumns: vi.fn(),
  reorderDatabaseRow: vi.fn(),
  unlinkRow: vi.fn(),
  updateDatabaseColumnOptions: vi.fn(),
  updateDatabaseView: vi.fn(),
  updateRowProperties: vi.fn()
}));

vi.mock('@/features/notes/api/note-client', () => ({
  pinNote: vi.fn(),
  unpinNote: vi.fn()
}));

vi.mock('@/features/notes/hooks/use-notes-changed', () => ({
  requestNotesReload: vi.fn()
}));

vi.mock('@/shared/ipc/external-link-client', () => ({
  openExternalUrl: vi.fn(async () => undefined)
}));

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const DATABASE: DatabaseDto = {
  id: 'db',
  hostNoteId: 'host',
  name: 'Tasks',
  columns: [
    { id: 'a', name: 'A', type: 'text' },
    { id: 'b', name: 'B', type: 'text' }
  ],
  schemaVersion: 1,
  view: EMPTY_VIEW,
  viewVersion: 1,
  createdAt: 0,
  updatedAt: 0
};

const ROW: DatabaseRowDto = {
  id: 'row',
  title: 'Untitled',
  groupId: null,
  version: 1,
  createdAt: 1,
  updatedAt: 1,
  parentId: 'host',
  databaseId: 'db',
  properties: {},
  invalidColumnIds: [],
  content: '',
  pinnedAt: null,
  icon: null,
  iconColor: null
};

let root: Root | null = null;
let actions: DatabaseActions | null = null;
const refetch = vi.fn();

function Probe() {
  actions = useDatabaseActions(refetch);
  return null;
}

beforeEach(() => {
  vi.clearAllMocks();
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(<Probe />));
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  actions = null;
  document.body.innerHTML = '';
});

function current(): DatabaseActions {
  if (!actions) {
    throw new Error('The hook is not mounted.');
  }
  return actions;
}

const STATUS_DATABASE: DatabaseDto = {
  ...DATABASE,
  columns: [
    {
      id: 'status',
      name: 'Status',
      type: 'select',
      options: ['Todo', 'Done'],
      optionColors: { Todo: 'default', Done: 'green' }
    }
  ]
};
const STATUS = STATUS_DATABASE.columns[0]!;

function withOptions(options: string[], schemaVersion: number): DatabaseDto {
  return {
    ...STATUS_DATABASE,
    schemaVersion,
    columns: [{ ...STATUS, options }]
  };
}

describe('select option actions', () => {
  it('creates, recolors and deletes options from the newest option list', async () => {
    vi.mocked(client.updateDatabaseColumnOptions)
      .mockResolvedValueOnce(withOptions(['Todo', 'Done', 'Blocked'], 2))
      .mockResolvedValueOnce(withOptions(['Todo', 'Done', 'Blocked'], 3))
      .mockResolvedValueOnce(withOptions(['Done', 'Blocked'], 4));
    await act(async () => {
      await Promise.all([
        current().createOption(STATUS_DATABASE, STATUS, 'Blocked', 'orange'),
        current().recolorOption(STATUS_DATABASE, STATUS, 'Blocked', 'red'),
        current().deleteOption(STATUS_DATABASE, STATUS, 'Todo')
      ]);
    });
    const requests = vi
      .mocked(client.updateDatabaseColumnOptions)
      .mock.calls.map(([request]) => request);
    expect(requests).toEqual([
      {
        databaseId: 'db',
        expectedSchemaVersion: 1,
        columnId: 'status',
        options: ['Todo', 'Done', 'Blocked'],
        optionColors: { Blocked: 'orange' }
      },
      {
        databaseId: 'db',
        expectedSchemaVersion: 2,
        columnId: 'status',
        options: ['Todo', 'Done', 'Blocked'],
        optionColors: { Blocked: 'red' }
      },
      {
        databaseId: 'db',
        expectedSchemaVersion: 3,
        columnId: 'status',
        options: ['Done', 'Blocked']
      }
    ]);
    expect(refetch).toHaveBeenCalledTimes(3);
  });

  it('appends a pasted list with rotating colors after the newest options', async () => {
    vi.mocked(client.updateDatabaseColumnOptions).mockResolvedValue(
      withOptions(['Todo', 'Done', 'A', 'B', 'C'], 2)
    );
    await act(async () => {
      await current().addOptions(STATUS_DATABASE, STATUS, ['A', 'B', 'C']);
    });
    expect(client.updateDatabaseColumnOptions).toHaveBeenCalledWith({
      databaseId: 'db',
      expectedSchemaVersion: 1,
      columnId: 'status',
      options: ['Todo', 'Done', 'A', 'B', 'C'],
      optionColors: { A: 'yellow', B: 'green', C: 'teal' }
    });
  });

  it('gives a new select column a different color per option', async () => {
    vi.mocked(client.addDatabaseColumn).mockResolvedValue({
      ...DATABASE,
      schemaVersion: 2
    });
    await act(async () => {
      await current().addColumn(DATABASE, {
        name: 'Status',
        type: 'select',
        options: ['Not started', 'In progress', 'Done']
      });
      await current().addColumn(DATABASE, { name: 'Notes', type: 'text' });
    });
    const requests = vi
      .mocked(client.addDatabaseColumn)
      .mock.calls.map(([request]) => request);
    expect(requests[0]?.optionColors).toEqual({
      'Not started': 'gray',
      'In progress': 'orange',
      Done: 'yellow'
    });
    expect(requests[1]?.optionColors).toBeUndefined();
  });

  it('colors only the options without a known color on a type change', async () => {
    vi.mocked(client.changeDatabaseColumnType).mockResolvedValue({
      ...DATABASE,
      schemaVersion: 2
    });
    const formerSelect = {
      id: 'a',
      name: 'A',
      type: 'text' as const,
      options: ['Todo', 'Done'],
      optionColors: { Done: 'red' }
    };
    const database = { ...DATABASE, columns: [formerSelect] };
    await act(async () => {
      await current().changeColumnType(database, formerSelect, 'select', [
        'Todo',
        'Done'
      ]);
    });
    expect(
      vi.mocked(client.changeDatabaseColumnType).mock.calls[0]?.[0].optionColors
    ).toEqual({ Todo: 'gray' });
  });

  it('renames an option through its own command', async () => {
    vi.mocked(client.renameDatabaseSelectOption).mockResolvedValue(
      withOptions(['Todo', 'Shipped'], 2)
    );
    let renamed: unknown = null;
    await act(async () => {
      renamed = await current().renameOption(
        STATUS_DATABASE,
        STATUS,
        'Done',
        'Shipped'
      );
    });
    expect(renamed).toBe(true);
    expect(client.renameDatabaseSelectOption).toHaveBeenCalledWith({
      databaseId: 'db',
      expectedSchemaVersion: 1,
      columnId: 'status',
      name: 'Done',
      newName: 'Shipped'
    });
    expect(current().resolveDatabase(STATUS_DATABASE).schemaVersion).toBe(2);
  });

  it('reports a failed option change and resolves to false', async () => {
    vi.mocked(client.updateDatabaseColumnOptions).mockRejectedValue({
      code: 'validation_failed',
      message: 'bad',
      retryable: false,
      requestId: 'r'
    });
    let result: unknown = null;
    await act(async () => {
      result = await current().createOption(
        STATUS_DATABASE,
        STATUS,
        'Todo',
        'gray'
      );
    });
    expect(result).toBe(false);
    expect(current().notice).not.toBeNull();
  });
});

describe('useDatabaseActions', () => {
  it('runs quick view changes one after another, each from the newest view', async () => {
    vi.mocked(client.updateDatabaseView).mockImplementation(async request => ({
      ...DATABASE,
      view: {
        hiddenColumnIds: request.hiddenColumnIds,
        sort: request.sort,
        columnWidths: request.columnWidths
      },
      viewVersion: request.expectedViewVersion + 1
    }));
    await act(async () => {
      await Promise.all([
        current().updateView(DATABASE, (view, latest) =>
          withColumnHidden(view, latest.columns, 'a', true)
        ),
        current().updateView(DATABASE, (view, latest) =>
          withColumnHidden(view, latest.columns, 'b', true)
        ),
        current().updateView(DATABASE, view =>
          withColumnWidth(view, TITLE_COLUMN_WIDTH_KEY, 320)
        )
      ]);
    });
    const calls = vi.mocked(client.updateDatabaseView).mock.calls;
    expect(calls.map(([request]) => request.expectedViewVersion)).toEqual([
      1, 2, 3
    ]);
    expect(calls[1]?.[0].hiddenColumnIds).toEqual(['a', 'b']);
    expect(calls[1]?.[0].columnWidths).toEqual({});
    expect(calls[2]?.[0].hiddenColumnIds).toEqual(['a', 'b']);
    expect(calls[2]?.[0].columnWidths).toEqual({ title: 320 });
    expect(current().resolveDatabase(DATABASE).viewVersion).toBe(4);
    expect(refetch).toHaveBeenCalledTimes(3);
  });

  it('builds schema changes from the newest schema version (rename on blur, then a menu action)', async () => {
    vi.mocked(client.renameDatabaseColumn).mockResolvedValue({
      ...DATABASE,
      schemaVersion: 2
    });
    vi.mocked(client.deleteDatabaseColumn).mockResolvedValue({
      ...DATABASE,
      schemaVersion: 3
    });
    await act(async () => {
      await Promise.all([
        current().renameColumn(DATABASE, DATABASE.columns[0]!, 'Renamed'),
        current().deleteColumn(DATABASE, DATABASE.columns[1]!)
      ]);
    });
    expect(
      vi.mocked(client.deleteDatabaseColumn).mock.calls[0]?.[0]
        .expectedSchemaVersion
    ).toBe(2);
  });

  it('creates an untitled row, returns it, and renames it with its latest version', async () => {
    vi.mocked(client.createDatabaseRow).mockResolvedValue(ROW);
    vi.mocked(client.renameDatabaseRow).mockResolvedValue({
      ...ROW,
      title: 'Plan',
      version: 2
    });
    let created: unknown = null;
    await act(async () => {
      created = await current().addRow('db');
    });
    expect(client.createDatabaseRow).toHaveBeenCalledWith({ databaseId: 'db' });
    expect(created).toEqual(ROW);
    await act(async () => {
      await current().renameRow({ ...ROW }, 'Plan');
    });
    expect(client.renameDatabaseRow).toHaveBeenCalledWith({
      noteId: 'row',
      title: 'Plan',
      expectedVersion: 1
    });
    vi.mocked(client.updateRowProperties).mockResolvedValue({
      ...ROW,
      version: 3
    });
    await act(async () => {
      await current().setCell(ROW, DATABASE.columns[0]!, 'x');
    });
    expect(
      vi.mocked(client.updateRowProperties).mock.calls[0]?.[0].expectedVersion
    ).toBe(2);
  });

  it('reports a conflict, refetches and resolves to null', async () => {
    vi.mocked(client.addDatabaseColumn).mockRejectedValue({
      code: 'conflict',
      message: 'stale',
      retryable: false,
      requestId: 'r'
    });
    let result: unknown = 'pending';
    await act(async () => {
      result = await current().addColumn(
        DATABASE,
        { name: 'C', type: 'url' },
        0
      );
    });
    expect(result).toBeNull();
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(current().notice).not.toBeNull();
  });
});

describe('row order and bulk row actions', () => {
  const OTHER: DatabaseRowDto = { ...ROW, id: 'other', version: 4 };

  it('creates a row next to an anchor and reorders with the row version', async () => {
    vi.mocked(client.createDatabaseRow).mockResolvedValue(ROW);
    vi.mocked(client.reorderDatabaseRow).mockResolvedValue({ ...ROW });
    await act(async () => {
      await current().addRow('db', { noteId: 'other', placement: 'before' });
    });
    expect(client.createDatabaseRow).toHaveBeenCalledWith({
      databaseId: 'db',
      anchor: { noteId: 'other', placement: 'before' }
    });
    let isDone = false;
    await act(async () => {
      isDone = await current().reorderRow('db', OTHER, {
        noteId: 'row',
        placement: 'after'
      });
    });
    expect(isDone).toBe(true);
    expect(client.reorderDatabaseRow).toHaveBeenCalledWith({
      databaseId: 'db',
      noteId: 'other',
      expectedVersion: 4,
      anchor: { noteId: 'row', placement: 'after' }
    });
  });

  it('duplicates and deletes rows through the bulk commands', async () => {
    vi.mocked(client.duplicateDatabaseRows).mockResolvedValue([
      { ...ROW, id: 'copy' }
    ]);
    vi.mocked(client.deleteDatabaseRows).mockResolvedValue({
      deletedNoteIds: ['row', 'other']
    });
    let copies: unknown = null;
    await act(async () => {
      copies = await current().duplicateRows('db', [ROW]);
    });
    expect(client.duplicateDatabaseRows).toHaveBeenCalledWith({
      databaseId: 'db',
      noteIds: ['row']
    });
    expect(copies).toEqual([{ ...ROW, id: 'copy' }]);
    await act(async () => {
      await current().deleteRows('db', [ROW, OTHER]);
    });
    expect(client.deleteDatabaseRows).toHaveBeenCalledTimes(1);
    expect(client.deleteDatabaseRows).toHaveBeenCalledWith({
      databaseId: 'db',
      noteIds: ['row', 'other']
    });
  });

  it('unlinks rows one by one and notices a partial failure once', async () => {
    vi.mocked(client.unlinkRow)
      .mockResolvedValueOnce({ ...ROW })
      .mockRejectedValueOnce({
        code: 'conflict',
        message: 'stale',
        retryable: false,
        requestId: 'r'
      });
    let isDone: boolean | null = null;
    await act(async () => {
      isDone = await current().unlinkRows([ROW, OTHER]);
    });
    expect(isDone).toBe(false);
    expect(client.unlinkRow).toHaveBeenCalledTimes(2);
    expect(vi.mocked(client.unlinkRow).mock.calls[1]?.[0]).toEqual({
      noteId: 'other',
      expectedVersion: 4
    });
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(current().notice).toBe(
      databaseMessages.selection.partialFailure(1, 2)
    );
  });

  it('moves rows one by one to the target database', async () => {
    vi.mocked(client.moveRowToDatabase).mockResolvedValue({ ...ROW });
    await act(async () => {
      await current().moveRows([ROW, OTHER], 'archive');
    });
    expect(client.moveRowToDatabase).toHaveBeenCalledTimes(2);
    expect(vi.mocked(client.moveRowToDatabase).mock.calls[1]?.[0]).toEqual({
      noteId: 'other',
      targetDatabaseId: 'archive',
      expectedVersion: 4
    });
    expect(current().notice).toBeNull();
  });

  it('pins and unpins a row for Favorites', async () => {
    vi.mocked(noteClient.pinNote).mockResolvedValue({ ...ROW, pinnedAt: 9 });
    vi.mocked(noteClient.unpinNote).mockResolvedValue({ ...ROW });
    await act(async () => {
      await current().setFavorite(ROW, true);
      await current().setFavorite(ROW, false);
    });
    expect(noteClient.pinNote).toHaveBeenCalledWith('row');
    expect(noteClient.unpinNote).toHaveBeenCalledWith('row');
  });
});
