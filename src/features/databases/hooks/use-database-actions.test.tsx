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

vi.mock('../api/database-client', () => ({
  addDatabaseColumn: vi.fn(),
  changeDatabaseColumnType: vi.fn(),
  createDatabaseRow: vi.fn(),
  deleteDatabase: vi.fn(),
  deleteDatabaseColumn: vi.fn(),
  moveRowToDatabase: vi.fn(),
  renameDatabase: vi.fn(),
  renameDatabaseColumn: vi.fn(),
  renameDatabaseRow: vi.fn(),
  reorderDatabaseColumns: vi.fn(),
  unlinkRow: vi.fn(),
  updateDatabaseColumnOptions: vi.fn(),
  updateDatabaseView: vi.fn(),
  updateRowProperties: vi.fn()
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
  kind: 'page',
  groupId: null,
  version: 1,
  createdAt: 1,
  updatedAt: 1,
  parentId: 'host',
  databaseId: 'db',
  properties: {},
  invalidColumnIds: [],
  content: '',
  pinnedAt: null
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
