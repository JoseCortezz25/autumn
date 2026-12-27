import { useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { useCopyFeedback } from '@/shared/hooks/use-copy-feedback';
import { Button } from '@/shared/ui/atoms/button';
import { Icon } from '@/shared/ui/atoms/icon';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { NoteIconGlyph } from '@/features/notes';
import { ConfirmDialog } from '@/shared/ui/molecules/confirm-dialog';
import { MenuPopover } from '@/shared/ui/molecules/menu-popover';
import type {
  MenuEntry,
  MenuLeafEntry
} from '@/shared/ui/molecules/menu-popover';
import { formatNoteCreatedAt } from '@/shared/i18n/format-timestamp';
import { ColumnTypeIcon, columnTypeIconName } from '../atoms/column-type-icon';
import { DatabaseColumnResizeHandle } from '../atoms/database-column-resize-handle';
import { DatabaseOpenPill } from '../atoms/database-open-pill';
import { DatabaseSelectCheckbox } from '../atoms/database-select-checkbox';
import { DatabaseTextField } from '../atoms/database-text-field';
import { DatabaseTitleInput } from '../atoms/database-title-input';
import { DatabaseAddPropertyPanel } from '../molecules/database-add-property-panel';
import { DatabaseCell } from '../molecules/database-cell';
import type { DatabaseSelectOptionHandlers } from '../molecules/database-select-cell';
import { DatabaseColumnHeader } from '../molecules/database-column-header';
import { DatabaseNotice } from '../molecules/database-notice';
import { DatabaseSelectOptionsPanel } from '../molecules/database-select-options-panel';
import { DatabasePropertyNameField } from '../molecules/database-property-name-field';
import { DatabaseRowGutter } from '../molecules/database-row-gutter';
import { DatabaseSelectionToolbar } from '../molecules/database-selection-toolbar';
import { DatabaseViewSettingsPanel } from '../molecules/database-view-settings-panel';
import type {
  ColumnDto,
  DatabaseDto,
  DatabaseRowDto,
  DatabaseRowsDto
} from '../../api/database.contracts';
import type {
  DatabaseActions,
  ViewChange
} from '../../hooks/use-database-actions';
import { ROW_ID_ATTRIBUTE, useRowDrag } from '../../hooks/use-row-drag';
import { insertionIndex, placeColumnId } from '../../model/column-order';
import {
  ROW_STEPS,
  dropAnchor,
  idRange,
  stepAnchor,
  wikiLinkTo
} from '../../model/row-order';
import { NOTE_PLACEMENTS } from '@/features/notes/api/note.contracts';
import {
  duplicateColumnName,
  resolveNewColumnName
} from '../../model/column-rename';
import {
  COLUMN_TYPES,
  COLUMN_TYPE_ORDER,
  isColumnType,
  isEditableColumnType
} from '../../model/column-value';
import type { ColumnType } from '../../model/column-value';
import {
  MAX_COLUMN_WIDTH,
  MIN_COLUMN_WIDTH,
  SORT_DIRECTIONS,
  SORT_KEYS,
  TITLE_COLUMN_WIDTH_KEY,
  columnWidthOf,
  isSortDirection,
  prunedColumnWidths,
  sortDirectionOf,
  sortRows,
  visibleColumns,
  withColumnHidden,
  withColumnWidth,
  withEveryColumnHidden,
  withSort
} from '../../model/database-view';
import type { SortDirection } from '../../model/database-view';
import { selectOptionsOf } from '../../model/select-options';
import type { OptionNameProblem } from '../../model/select-options';
import {
  columnTypeLabel,
  databaseMessages,
  optionNameProblemMessage
} from '../../messages';

export interface MoveTarget {
  id: string;
  name: string;
}

export interface DatabaseTableProps {
  snapshot: DatabaseRowsDto;
  /** Other databases of the workspace: the row move targets. */
  moveTargets: ReadonlyArray<MoveTarget>;
  actions: DatabaseActions;
  onOpenNote: (noteId: string) => void;
}

/** Longest database name the backend accepts. */
const MAX_DATABASE_NAME_CHARS = 80;
/** Longest row (note) title the backend accepts. */
const MAX_ROW_TITLE_CHARS = 200;
/** Room for the last column ("Add property" header). */
const TRAILING_COLUMN_WIDTH = 160;

function optionsFor(column: ColumnDto): string[] {
  return column.options && column.options.length > 0
    ? [...column.options]
    : [...databaseMessages.defaultColumns.statusOptions];
}

function defaultOptionsFor(type: ColumnType): string[] | undefined {
  return type === COLUMN_TYPES.select
    ? [...databaseMessages.defaultColumns.statusOptions]
    : undefined;
}

/** Text of a computed cell: the row's creation or last edit time. */
function computedText(
  row: DatabaseRowDto,
  column: ColumnDto
): string | undefined {
  if (column.type === COLUMN_TYPES.createdTime) {
    return formatNoteCreatedAt(row.createdAt);
  }
  if (column.type === COLUMN_TYPES.lastEditedTime) {
    return formatNoteCreatedAt(row.updatedAt);
  }
  return undefined;
}

function sortLabelFor(name: string, direction: SortDirection | null): string {
  if (direction === SORT_DIRECTIONS.ascending) {
    return databaseMessages.sortedAscending(name);
  }
  if (direction === SORT_DIRECTIONS.descending) {
    return databaseMessages.sortedDescending(name);
  }
  return name;
}

/**
 * The database block: a title with its controls (view settings and "New"),
 * then the table. Rows show in the view's sort (or their manual order),
 * hidden columns are left out, and every change goes through `actions`.
 * Each row has a hover gutter left of the grid: "+" adds a page next to it
 * and the handle opens the row menu or drags the row (manual order only).
 */
export function DatabaseTable({
  snapshot,
  moveTargets,
  actions,
  onOpenNote
}: DatabaseTableProps) {
  const database = actions.resolveDatabase(snapshot.database);
  const { view } = database;
  const columns = visibleColumns(database.columns, view);
  const rows = sortRows(snapshot.rows, database.columns, view.sort);
  const columnIds = database.columns.map(column => column.id);
  const orderedRowIds = rows.map(row => row.id);
  /** A sort decides the order: manual reorder is off and "+" appends. */
  const isSorted = Boolean(view.sort);

  const [optionsColumnId, setOptionsColumnId] = useState<string | null>(null);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  /** Column whose property menu is open under its header. */
  const [menuColumnId, setMenuColumnId] = useState<string | null>(null);
  /** Column whose property menu is open from "Edit properties". */
  const [settingsMenuColumnId, setSettingsMenuColumnId] = useState<
    string | null
  >(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isAddPropertyOpen, setIsAddPropertyOpen] = useState(false);
  /**
   * A new row whose title is being typed. Other rows edit their title in
   * place through an always-on field.
   */
  const [editingTitleRowId, setEditingTitleRowId] = useState<string | null>(
    null
  );
  /**
   * Widths being dragged, or saved but not yet in the view, by width key
   * (`title` or a column id). They win over the view's widths.
   */
  const [draftWidths, setDraftWidths] = useState<Record<string, number>>({});
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const addPropertyButtonRef = useRef<HTMLButtonElement>(null);
  const newRowRef = useRef<HTMLTableRowElement>(null);
  const resizeLayerRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  /** Row whose menu is open from its handle. */
  const [menuRowId, setMenuRowId] = useState<string | null>(null);
  /** The handle the row menu is placed under (and focus returns to). */
  const rowMenuAnchorRef = useRef<HTMLButtonElement | null>(null);
  const handleRefs = useRef(new Map<string, HTMLButtonElement>());
  /** Rows waiting for the delete confirmation. */
  const [rowsToDelete, setRowsToDelete] = useState<DatabaseRowDto[] | null>(
    null
  );
  const { lastOutcome: copyOutcome, copy } = useCopyFeedback();
  /**
   * Selected rows: presentation state only, never persisted. Ids of rows
   * that left the table are ignored (see `selectedRows`).
   */
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  /** Last row toggled by hand: where a Shift-click range starts. */
  const selectionAnchorRef = useRef<string | null>(null);
  const blockRef = useRef<HTMLDivElement>(null);
  const selectedRows = rows.filter(row => selectedIds.has(row.id));
  const isSelecting = selectedRows.length > 0;
  const isAllSelected = rows.length > 0 && selectedRows.length === rows.length;
  const drag = useRowDrag({
    isEnabled: !isSorted,
    onDrop: (rowId, target) => {
      const row = rows.find(candidate => candidate.id === rowId);
      const anchor = dropAnchor(orderedRowIds, rowId, target);
      if (row && anchor) {
        void actions.reorderRow(database.id, row, anchor);
      }
    },
    onBlocked: () =>
      actions.reportNotice(databaseMessages.reorderDisabledBySort)
  });

  // The grips stop above the "New page" row, which has no column lines.
  useLayoutEffect(() => {
    const newRow = newRowRef.current;
    const layer = resizeLayerRef.current;
    if (!newRow || !layer) {
      return;
    }
    const sync = () => {
      layer.style.bottom = `${newRow.offsetHeight}px`;
    };
    sync();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(sync);
    observer.observe(newRow);
    return () => observer.disconnect();
  }, []);

  const optionsColumn = database.columns.find(
    column => column.id === optionsColumnId
  );
  const settingsMenuColumn = database.columns.find(
    column => column.id === settingsMenuColumnId
  );
  const menuRow = rows.find(row => row.id === menuRowId);

  function setView(change: ViewChange) {
    void actions.updateView(database, change);
  }

  function widthOf(key: string): number {
    return draftWidths[key] ?? columnWidthOf(view, key);
  }

  function setDraftWidth(key: string, width: number) {
    setDraftWidths(current => ({ ...current, [key]: width }));
  }

  /** Drops the draft of `key` unless a newer one (another drag) replaced it. */
  function clearDraftWidth(key: string, width: number) {
    setDraftWidths(current => {
      if (current[key] !== width) {
        return current;
      }
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  /** One view write per finished resize; the draft shows until it lands. */
  function handleResizeEnd(key: string, width: number) {
    setDraftWidth(key, width);
    void actions
      .updateView(database, (current, latest) =>
        withColumnWidth(
          {
            ...current,
            columnWidths: prunedColumnWidths(current, latest.columns)
          },
          key,
          width
        )
      )
      .finally(() => clearDraftWidth(key, width));
  }

  function dropDraftWidth(key: string) {
    setDraftWidths(current => {
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  function handleResetWidth(key: string) {
    dropDraftWidth(key);
    if (view.columnWidths[key] === undefined) {
      return;
    }
    setView(current => withColumnWidth(current, key, null));
  }

  function renderResizeHandle(key: string, name: string) {
    return (
      <DatabaseColumnResizeHandle
        label={databaseMessages.resizeColumn(name)}
        width={widthOf(key)}
        minWidth={MIN_COLUMN_WIDTH}
        maxWidth={MAX_COLUMN_WIDTH}
        onResize={width => setDraftWidth(key, width)}
        onResizeEnd={width => handleResizeEnd(key, width)}
        onResizeCancel={() => dropDraftWidth(key)}
        onReset={() => handleResetWidth(key)}
      />
    );
  }

  /**
   * One grip per column boundary, spanning the whole table height (header and
   * rows), placed at the column's right edge from the same widths as the
   * <colgroup>.
   */
  function renderResizeLayer() {
    const resizable = [
      { key: TITLE_COLUMN_WIDTH_KEY, name: databaseMessages.titleColumn },
      ...columns.map(column => ({ key: column.id, name: column.name }))
    ];
    let edge = 0;
    return (
      <div ref={resizeLayerRef} className="database-table__resize-layer">
        {resizable.map(({ key, name }) => {
          edge += widthOf(key);
          return (
            <div
              key={key}
              className="database-table__resize-slot"
              style={{ left: edge }}
            >
              {renderResizeHandle(key, name)}
            </div>
          );
        })}
      </div>
    );
  }

  function setSortTo(key: string, direction: SortDirection | null) {
    setView(current =>
      withSort(current, direction === null ? null : { key, direction })
    );
  }

  /** Adds a column and opens its property menu once it is in the table. */
  async function addColumnAndEdit(
    column: { name: string; type: ColumnType; options?: string[] },
    position?: number
  ) {
    const updated = await actions.addColumn(database, column, position);
    const added =
      position === undefined
        ? updated?.columns[updated.columns.length - 1]
        : updated?.columns[position];
    if (added) {
      setMenuColumnId(added.id);
    }
  }

  function reportOptionNameProblem(problem: OptionNameProblem) {
    actions.reportNotice(optionNameProblemMessage(problem));
  }

  /** Option management of a select cell; creating an option also picks it. */
  function selectHandlersFor(
    row: DatabaseRowDto,
    column: ColumnDto
  ): DatabaseSelectOptionHandlers {
    return {
      onCreateOption: async (name, color) => {
        if (await actions.createOption(database, column, name, color)) {
          void actions.setCell(row, column, name);
        }
      },
      onRenameOption: (name, newName) =>
        void actions.renameOption(database, column, name, newName),
      onRecolorOption: (name, color) =>
        void actions.recolorOption(database, column, name, color),
      onDeleteOption: name => void actions.deleteOption(database, column, name),
      onRejectOptionName: reportOptionNameProblem,
      onEditProperty: () => setOptionsColumnId(column.id)
    };
  }

  async function handleNewRow() {
    const created = await actions.addRow(database.id);
    if (created) {
      setEditingTitleRowId(created.id);
    }
  }

  /**
   * "+" of a row: a page below it, or above with Option. Under a sort the
   * position would not show, so the page is appended instead.
   */
  async function handleAddRowNextTo(row: DatabaseRowDto, isAbove: boolean) {
    const created = await actions.addRow(
      database.id,
      isSorted
        ? undefined
        : {
            noteId: row.id,
            placement: isAbove ? NOTE_PLACEMENTS.before : NOTE_PLACEMENTS.after
          }
    );
    if (created) {
      setEditingTitleRowId(created.id);
    }
  }

  function handleHandleClick(row: DatabaseRowDto) {
    if (drag.consumeClick()) {
      return;
    }
    if (menuRowId === row.id) {
      setMenuRowId(null);
      return;
    }
    rowMenuAnchorRef.current = handleRefs.current.get(row.id) ?? null;
    setMenuRowId(row.id);
  }

  /** Alt+ArrowUp/Down on the handle: the keyboard way to reorder a row. */
  function handleHandleKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    row: DatabaseRowDto
  ) {
    if (
      !event.altKey ||
      (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')
    ) {
      return;
    }
    event.preventDefault();
    if (isSorted) {
      actions.reportNotice(databaseMessages.reorderDisabledBySort);
      return;
    }
    const anchor = stepAnchor(
      orderedRowIds,
      row.id,
      event.key === 'ArrowUp' ? ROW_STEPS.up : ROW_STEPS.down
    );
    if (anchor) {
      void actions.reorderRow(database.id, row, anchor);
    }
  }

  /**
   * "Edit property": moves focus into the row's cell of that column, and
   * opens its picker when the cell is a button (date, select).
   */
  function focusCell(rowId: string, columnId: string) {
    window.setTimeout(() => {
      const rowElement = Array.from(
        tableRef.current?.querySelectorAll<HTMLElement>(
          `tr[${ROW_ID_ATTRIBUTE}]`
        ) ?? []
      ).find(element => element.getAttribute(ROW_ID_ATTRIBUTE) === rowId);
      const cell = Array.from(
        rowElement?.querySelectorAll<HTMLElement>('td[data-cell-key]') ?? []
      ).find(element => element.dataset.cellKey === columnId);
      const target = cell?.querySelector<HTMLElement>(
        'input, textarea, select, button'
      );
      if (!target) {
        return;
      }
      target.focus();
      if (target instanceof HTMLButtonElement) {
        target.click();
      }
    }, 0);
  }

  function clearSelection() {
    selectionAnchorRef.current = null;
    setSelectedIds(new Set());
  }

  /**
   * A row checkbox: toggles the row, or with Shift selects every row from
   * the last toggled one to this one (in the order shown).
   */
  function handleToggleRow(row: DatabaseRowDto, isRange: boolean) {
    const anchorId = selectionAnchorRef.current;
    setSelectedIds(current => {
      const next = new Set(current);
      if (isRange && anchorId !== null) {
        for (const id of idRange(orderedRowIds, anchorId, row.id)) {
          next.add(id);
        }
      } else if (next.has(row.id)) {
        next.delete(row.id);
      } else {
        next.add(row.id);
      }
      return next;
    });
    selectionAnchorRef.current = row.id;
  }

  function handleToggleAll() {
    if (isAllSelected) {
      clearSelection();
      return;
    }
    selectionAnchorRef.current = null;
    setSelectedIds(new Set(orderedRowIds));
  }

  /** Escape inside the table (not in a menu or a dialog) drops the selection. */
  function handleBlockKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (
      event.key !== 'Escape' ||
      !isSelecting ||
      event.defaultPrevented ||
      !(event.target instanceof Node) ||
      !blockRef.current?.contains(event.target)
    ) {
      return;
    }
    event.preventDefault();
    clearSelection();
  }

  /** Runs a bulk action on the selected rows, then drops the selection. */
  function runOnSelection(
    action: (selected: DatabaseRowDto[]) => Promise<unknown>
  ) {
    const selected = selectedRows;
    clearSelection();
    void action(selected);
  }

  const selectionEntries: MenuEntry[] = [
    {
      kind: 'item',
      id: 'duplicate',
      label: databaseMessages.rowActions.duplicate,
      icon: 'copy',
      onSelect: () =>
        runOnSelection(selected => actions.duplicateRows(database.id, selected))
    },
    {
      kind: 'submenu',
      id: 'move-to',
      label: databaseMessages.rowActions.moveTo,
      icon: 'folderMove',
      entries: moveTargetEntries(targetId =>
        runOnSelection(selected => actions.moveRows(selected, targetId))
      )
    },
    {
      kind: 'item',
      id: 'unlink',
      label: databaseMessages.rowActions.unlink,
      icon: 'unsplit',
      onSelect: () => runOnSelection(selected => actions.unlinkRows(selected))
    }
  ];

  /**
   * Tab from a text field (title or text-like cell) moves to the next
   * editable cell, wrapping to the next row, instead of stopping on the
   * row's own buttons. At the table's edges the browser takes over.
   */
  function handleBodyKeyDown(event: KeyboardEvent<HTMLTableSectionElement>) {
    if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    const target = event.target;
    if (
      !(target instanceof HTMLInputElement) ||
      !target.classList.contains(TEXT_FIELD_CLASS) ||
      !event.currentTarget.contains(target)
    ) {
      return;
    }
    if (focusAdjacentCell(target, event.shiftKey)) {
      event.preventDefault();
    }
  }

  function handleRowTitleCommit(row: DatabaseRowDto, text: string) {
    setEditingTitleRowId(null);
    const title = text.trim();
    if (title !== '' && title !== row.title) {
      void actions.renameRow(row, title);
    }
  }

  function propertyEntries(
    column: ColumnDto,
    current: DatabaseDto
  ): MenuEntry[] {
    const currentType = isColumnType(column.type) ? column.type : null;
    const isHidden = current.view.hiddenColumnIds.includes(column.id);
    const direction = sortDirectionOf(current.view, column.id);
    const typeEntries: MenuLeafEntry[] = COLUMN_TYPE_ORDER.map<MenuLeafEntry>(
      type => ({
        kind: 'item',
        id: `type-${type}`,
        label: columnTypeLabel(type),
        icon: columnTypeIconName(type),
        isChecked: currentType === type,
        isDisabled: currentType === type,
        onSelect: () =>
          void actions.changeColumnType(
            current,
            column,
            type,
            type === COLUMN_TYPES.select ? optionsFor(column) : undefined
          )
      })
    );
    const entries: MenuEntry[] = [
      {
        kind: 'custom',
        id: 'name',
        render: close => (
          <DatabasePropertyNameField
            type={column.type}
            typeLabel={columnTypeLabel(column.type)}
            currentName={column.name}
            ariaLabel={databaseMessages.propertyName}
            onRename={name => void actions.renameColumn(current, column, name)}
            onDone={close}
          />
        )
      },
      { kind: 'separator', id: 'name-separator' }
    ];
    if (currentType === COLUMN_TYPES.select) {
      entries.push({
        kind: 'item',
        id: 'edit-property',
        label: databaseMessages.propertyActions.edit,
        icon: 'sliders',
        onSelect: () => setOptionsColumnId(column.id)
      });
    }
    entries.push(
      {
        kind: 'submenu',
        id: 'change-type',
        label: databaseMessages.propertyActions.changeType,
        icon: 'swap',
        entries: typeEntries
      },
      { kind: 'separator', id: 'view-separator' },
      {
        kind: 'item',
        id: 'sort-ascending',
        label: databaseMessages.propertyActions.sortAscending,
        icon: 'arrowUp',
        isChecked: direction === SORT_DIRECTIONS.ascending,
        onSelect: () => setSortTo(column.id, SORT_DIRECTIONS.ascending)
      },
      {
        kind: 'item',
        id: 'sort-descending',
        label: databaseMessages.propertyActions.sortDescending,
        icon: 'arrowDown',
        isChecked: direction === SORT_DIRECTIONS.descending,
        onSelect: () => setSortTo(column.id, SORT_DIRECTIONS.descending)
      },
      {
        kind: 'item',
        id: 'hide',
        label: isHidden
          ? databaseMessages.propertyActions.show
          : databaseMessages.propertyActions.hide,
        icon: isHidden ? 'eye' : 'eyeOff',
        onSelect: () =>
          setView((currentView, latest) =>
            withColumnHidden(currentView, latest.columns, column.id, !isHidden)
          )
      },
      { kind: 'separator', id: 'insert-separator' },
      {
        kind: 'item',
        id: 'insert-left',
        label: databaseMessages.propertyActions.insertLeft,
        icon: 'insertLeft',
        onSelect: () =>
          void addColumnAndEdit(
            {
              name: columnTypeLabel(COLUMN_TYPES.text),
              type: COLUMN_TYPES.text
            },
            insertionIndex(columnIds, column.id, 'left')
          )
      },
      {
        kind: 'item',
        id: 'insert-right',
        label: databaseMessages.propertyActions.insertRight,
        icon: 'insertRight',
        onSelect: () =>
          void addColumnAndEdit(
            {
              name: columnTypeLabel(COLUMN_TYPES.text),
              type: COLUMN_TYPES.text
            },
            insertionIndex(columnIds, column.id, 'right')
          )
      }
    );
    if (currentType !== null) {
      entries.push({
        kind: 'item',
        id: 'duplicate',
        label: databaseMessages.propertyActions.duplicate,
        icon: 'copy',
        onSelect: () =>
          void addColumnAndEdit(
            {
              name: duplicateColumnName(
                column.name,
                databaseMessages.duplicateSuffix
              ),
              type: currentType,
              options:
                currentType === COLUMN_TYPES.select
                  ? [...(column.options ?? [])]
                  : undefined
            },
            insertionIndex(columnIds, column.id, 'right')
          )
      });
    }
    entries.push({
      kind: 'item',
      id: 'delete',
      label: databaseMessages.propertyActions.delete,
      icon: 'trash',
      isDanger: true,
      onSelect: () => void actions.deleteColumn(current, column)
    });
    return entries;
  }

  /** The other databases as "Move to" items (or a disabled placeholder). */
  function moveTargetEntries(
    onMove: (targetId: string) => void
  ): MenuLeafEntry[] {
    const targets = moveTargets
      .filter(target => target.id !== database.id)
      .map<MenuLeafEntry>(target => ({
        kind: 'item',
        id: `move-${target.id}`,
        label: target.name,
        icon: 'database',
        onSelect: () => onMove(target.id)
      }));
    return targets.length > 0
      ? targets
      : [
          {
            kind: 'item',
            id: 'no-targets',
            label: databaseMessages.rowActions.noTargets,
            isDisabled: true,
            onSelect: () => undefined
          }
        ];
  }

  /** "Edit property": the row's writable cells (computed ones are skipped). */
  function editPropertyEntries(row: DatabaseRowDto): MenuLeafEntry[] {
    const editable = columns.flatMap<MenuLeafEntry>(column =>
      isEditableColumnType(column.type)
        ? [
            {
              kind: 'item',
              id: `edit-${column.id}`,
              label: column.name,
              icon: columnTypeIconName(column.type),
              onSelect: () => focusCell(row.id, column.id)
            }
          ]
        : []
    );
    return editable.length > 0
      ? editable
      : [
          {
            kind: 'item',
            id: 'no-editable-property',
            label: databaseMessages.rowActions.noEditableProperty,
            isDisabled: true,
            onSelect: () => undefined
          }
        ];
  }

  /** The row menu opened from the handle, in Notion's order. */
  function rowEntries(row: DatabaseRowDto): MenuEntry[] {
    const title = row.title || databaseMessages.untitledRow;
    const isFavorite = row.pinnedAt !== null;
    return [
      {
        kind: 'heading',
        id: 'page-heading',
        label: databaseMessages.rowActions.pageHeading
      },
      {
        kind: 'item',
        id: 'favorite',
        label: isFavorite
          ? databaseMessages.rowActions.removeFromFavorites
          : databaseMessages.rowActions.addToFavorites,
        icon: 'star',
        onSelect: () => void actions.setFavorite(row, !isFavorite)
      },
      {
        kind: 'submenu',
        id: 'edit-property',
        label: databaseMessages.rowActions.editProperty,
        icon: 'pencil',
        entries: editPropertyEntries(row)
      },
      { kind: 'separator', id: 'open-separator' },
      {
        kind: 'item',
        id: 'open',
        label: databaseMessages.rowActions.open,
        icon: 'externalLink',
        keywords: [databaseMessages.rowActions.openAsNote],
        onSelect: () => onOpenNote(row.id)
      },
      {
        kind: 'item',
        id: 'copy-link',
        label: databaseMessages.rowActions.copyLink,
        icon: 'link',
        onSelect: () => copy(row.id, wikiLinkTo(title))
      },
      {
        kind: 'item',
        id: 'duplicate',
        label: databaseMessages.rowActions.duplicate,
        icon: 'copy',
        onSelect: () => void actions.duplicateRows(database.id, [row])
      },
      {
        kind: 'submenu',
        id: 'move-to',
        label: databaseMessages.rowActions.moveTo,
        icon: 'folderMove',
        entries: moveTargetEntries(
          targetId => void actions.moveRow(row, targetId)
        )
      },
      {
        kind: 'item',
        id: 'unlink',
        label: databaseMessages.rowActions.unlink,
        icon: 'unsplit',
        onSelect: () => void actions.unlinkRow(row)
      },
      {
        kind: 'item',
        id: 'delete',
        label: databaseMessages.rowActions.delete,
        icon: 'trash',
        isDanger: true,
        onSelect: () => setRowsToDelete([row])
      },
      { kind: 'separator', id: 'footer-separator' },
      {
        kind: 'custom',
        id: 'last-edited',
        render: () => (
          <p className="database-row-menu__footer">
            {databaseMessages.rowActions.lastEdited(
              formatNoteCreatedAt(row.updatedAt)
            )}
          </p>
        )
      }
    ];
  }

  const databaseEntries: MenuEntry[] = [
    {
      kind: 'item',
      id: 'delete-database',
      label: databaseMessages.databaseActions.delete,
      icon: 'trash',
      isDanger: true,
      onSelect: () => setIsConfirmingDelete(true)
    }
  ];

  const settingsEntries: MenuEntry[] = [
    {
      kind: 'custom',
      id: 'view-settings',
      render: close => (
        <DatabaseViewSettingsPanel
          titleName={databaseMessages.titleColumn}
          properties={database.columns.map(column => ({
            id: column.id,
            name: column.name,
            type: column.type,
            isHidden: view.hiddenColumnIds.includes(column.id)
          }))}
          sort={
            view.sort && isSortDirection(view.sort.direction)
              ? { key: view.sort.key, direction: view.sort.direction }
              : null
          }
          onClose={close}
          onToggleHidden={(columnId, isHidden) =>
            setView((current, latest) =>
              withColumnHidden(current, latest.columns, columnId, isHidden)
            )
          }
          onSetAllHidden={isHidden =>
            setView((current, latest) =>
              withEveryColumnHidden(current, latest.columns, isHidden)
            )
          }
          onMove={(movingId, targetId, placement) => {
            const next = placeColumnId(
              columnIds,
              movingId,
              targetId,
              placement
            );
            if (next) {
              void actions.reorderColumns(database, next);
            }
          }}
          onSortChange={sort => setView(current => withSort(current, sort))}
          onEditProperty={columnId => {
            close();
            setSettingsMenuColumnId(columnId);
          }}
        />
      )
    }
  ];

  const addPropertyEntries: MenuEntry[] = [
    {
      kind: 'custom',
      id: 'add-property',
      render: close => (
        <DatabaseAddPropertyPanel
          types={COLUMN_TYPE_ORDER}
          typeLabel={columnTypeLabel}
          labels={databaseMessages.newProperty}
          onPick={(name, type) => {
            close();
            void addColumnAndEdit({
              name: resolveNewColumnName(name, columnTypeLabel(type)),
              type,
              options: defaultOptionsFor(type)
            });
          }}
        />
      )
    }
  ];

  const titleSort = sortDirectionOf(view, SORT_KEYS.title);
  const columnCount = columns.length + 2;
  const titleWidth = widthOf(TITLE_COLUMN_WIDTH_KEY);
  const tableWidth =
    columns.reduce((total, column) => total + widthOf(column.id), titleWidth) +
    TRAILING_COLUMN_WIDTH;
  /*
   * The table's full width, for the note editor: a top-level block grows to
   * it (into the free space right of the note column) before it scrolls.
   */
  const blockStyle = {
    '--database-table-width': `${tableWidth}px`
  } as CSSProperties;

  return (
    <div
      ref={blockRef}
      className="database-block"
      style={blockStyle}
      onKeyDown={handleBlockKeyDown}
    >
      <div className="database-block__header">
        <DatabaseTextField
          className="database-block__title"
          value={database.name}
          ariaLabel={databaseMessages.databaseActions.rename}
          placeholder={databaseMessages.titlePlaceholder}
          maxLength={MAX_DATABASE_NAME_CHARS}
          onCommit={text => {
            const name = text.trim();
            if (name !== '' && name !== database.name) {
              void actions.renameDatabase(database, name);
            }
          }}
        />
        <MenuPopover
          triggerLabel={databaseMessages.databaseMenu}
          entries={databaseEntries}
        />
        {isSelecting ? (
          <DatabaseSelectionToolbar
            labels={{
              count: databaseMessages.selection.count(selectedRows.length),
              delete: databaseMessages.selection.delete,
              more: databaseMessages.selection.more
            }}
            entries={selectionEntries}
            onDelete={() => setRowsToDelete(selectedRows)}
          />
        ) : null}
        <div className="database-block__actions">
          <IconButton
            ref={settingsButtonRef}
            icon="sliders"
            size="sm"
            label={databaseMessages.viewSettings.open}
            className="database-block__settings"
            aria-haspopup="dialog"
            aria-expanded={isSettingsOpen}
            onClick={() => setIsSettingsOpen(!isSettingsOpen)}
          />
          <Button
            variant="primary"
            size="sm"
            className="database-block__new"
            aria-label={databaseMessages.newRowLabel}
            onClick={() => void handleNewRow()}
          >
            {databaseMessages.newRow}
          </Button>
        </div>
        <MenuPopover
          triggerLabel={databaseMessages.viewSettings.title}
          role="dialog"
          entries={settingsEntries}
          panelClassName="database-popover"
          showTrigger={false}
          anchorRef={settingsButtonRef}
          isOpen={isSettingsOpen}
          onOpenChange={setIsSettingsOpen}
        />
        <MenuPopover
          triggerLabel={databaseMessages.propertyMenu(
            settingsMenuColumn?.name ?? ''
          )}
          entries={
            settingsMenuColumn
              ? propertyEntries(settingsMenuColumn, database)
              : []
          }
          showTrigger={false}
          anchorRef={settingsButtonRef}
          isOpen={settingsMenuColumn !== undefined}
          onOpenChange={isOpen => {
            if (!isOpen) {
              setSettingsMenuColumnId(null);
            }
          }}
        />
      </div>
      <span className="database-block__status" role="status">
        {copyOutcome
          ? copyOutcome.outcome === 'copied'
            ? databaseMessages.copyStatus.copied
            : databaseMessages.copyStatus.failed
          : null}
      </span>
      {actions.notice ? (
        <DatabaseNotice
          message={actions.notice}
          onDismiss={actions.dismissNotice}
        />
      ) : null}
      <div className="database-block__scroll">
        <div className="database-table__frame">
          <table
            ref={tableRef}
            className={
              isSelecting
                ? 'database-table database-table--selecting'
                : 'database-table'
            }
            style={{ width: tableWidth }}
          >
            <colgroup>
              <col style={{ width: titleWidth }} />
              {columns.map(column => (
                <col key={column.id} style={{ width: widthOf(column.id) }} />
              ))}
              <col />
            </colgroup>
            <thead>
              <tr>
                <th
                  scope="col"
                  className="database-table__title-head"
                  aria-sort={titleSort ?? undefined}
                >
                  {rows.length > 0 ? (
                    <span className="database-table__gutter database-table__gutter--head">
                      <DatabaseSelectCheckbox
                        isChecked={isAllSelected}
                        isIndeterminate={isSelecting && !isAllSelected}
                        ariaLabel={databaseMessages.rowGutter.selectAll}
                        onToggle={handleToggleAll}
                      />
                    </span>
                  ) : null}
                  <span className="database-table__title-label">
                    <ColumnTypeIcon type="title" />
                    <span>{databaseMessages.titleColumn}</span>
                    {titleSort ? (
                      <Icon
                        name={
                          titleSort === SORT_DIRECTIONS.ascending
                            ? 'arrowUp'
                            : 'arrowDown'
                        }
                        size={12}
                        aria-hidden="true"
                      />
                    ) : null}
                  </span>
                </th>
                {columns.map(column => {
                  const direction = sortDirectionOf(view, column.id);
                  return (
                    <th
                      scope="col"
                      key={column.id}
                      aria-sort={direction ?? undefined}
                    >
                      <DatabaseColumnHeader
                        name={column.name}
                        type={column.type}
                        typeLabel={columnTypeLabel(column.type)}
                        menuLabel={sortLabelFor(
                          databaseMessages.propertyMenu(column.name),
                          direction
                        )}
                        menuEntries={
                          menuColumnId === column.id
                            ? propertyEntries(column, database)
                            : []
                        }
                        isMenuOpen={menuColumnId === column.id}
                        onMenuOpenChange={isOpen =>
                          setMenuColumnId(isOpen ? column.id : null)
                        }
                        sortDirection={direction}
                      />
                    </th>
                  );
                })}
                <th scope="col" className="database-table__add-head">
                  <button
                    ref={addPropertyButtonRef}
                    type="button"
                    className="database-add-property-button"
                    aria-haspopup="dialog"
                    aria-expanded={isAddPropertyOpen}
                    onClick={() => setIsAddPropertyOpen(!isAddPropertyOpen)}
                  >
                    <Icon name="plus" size={14} aria-hidden="true" />
                    <span>{databaseMessages.addProperty}</span>
                  </button>
                  <MenuPopover
                    triggerLabel={databaseMessages.newProperty.dialog}
                    role="dialog"
                    entries={addPropertyEntries}
                    panelClassName="database-popover"
                    showTrigger={false}
                    anchorRef={addPropertyButtonRef}
                    isOpen={isAddPropertyOpen}
                    onOpenChange={setIsAddPropertyOpen}
                  />
                </th>
              </tr>
            </thead>
            <tbody onKeyDown={handleBodyKeyDown}>
              {rows.map(row => {
                const title = row.title || databaseMessages.untitledRow;
                return (
                  <tr
                    key={row.id}
                    data-row-id={row.id}
                    className="database-table__row"
                    data-selected={selectedIds.has(row.id) ? 'true' : undefined}
                    data-dragging={
                      drag.draggingRowId === row.id ? 'true' : undefined
                    }
                    data-drop={
                      drag.dropTarget?.noteId === row.id &&
                      drag.draggingRowId !== row.id
                        ? drag.dropTarget.placement
                        : undefined
                    }
                  >
                    <td className="database-table__title-cell">
                      <span className="database-table__gutter">
                        <DatabaseRowGutter
                          labels={{
                            add: databaseMessages.rowGutter.add(title),
                            addHint: databaseMessages.rowGutter.addHint,
                            handle: databaseMessages.rowGutter.handle(title),
                            handleHint: isSorted
                              ? databaseMessages.rowGutter.handleSortedHint
                              : databaseMessages.rowGutter.handleHint,
                            select: databaseMessages.rowGutter.select(title)
                          }}
                          isMenuOpen={menuRowId === row.id}
                          isSelected={selectedIds.has(row.id)}
                          onToggleSelected={isRange =>
                            handleToggleRow(row, isRange)
                          }
                          handleRef={element => {
                            if (element) {
                              handleRefs.current.set(row.id, element);
                            } else {
                              handleRefs.current.delete(row.id);
                            }
                          }}
                          onAdd={isAbove =>
                            void handleAddRowNextTo(row, isAbove)
                          }
                          onHandleClick={() => handleHandleClick(row)}
                          onHandlePointerDown={event =>
                            drag.startDrag(event, row.id)
                          }
                          onHandleKeyDown={event =>
                            handleHandleKeyDown(event, row)
                          }
                        />
                      </span>
                      <span className="database-table__title-content">
                        <NoteIconGlyph
                          icon={row.icon}
                          color={row.iconColor}
                          size={14}
                          className="database-table__row-icon"
                        />
                        {editingTitleRowId === row.id ? (
                          <DatabaseTitleInput
                            ariaLabel={databaseMessages.rowTitleLabel}
                            placeholder={databaseMessages.untitledRow}
                            maxLength={MAX_ROW_TITLE_CHARS}
                            onCommit={text => handleRowTitleCommit(row, text)}
                            onCancel={() => setEditingTitleRowId(null)}
                          />
                        ) : (
                          <>
                            <DatabaseTextField
                              className="database-row-title"
                              value={row.title}
                              ariaLabel={databaseMessages.rowTitleFieldLabel(
                                title
                              )}
                              placeholder={databaseMessages.untitledRow}
                              maxLength={MAX_ROW_TITLE_CHARS}
                              isBlankReverted
                              onCommit={text => handleRowTitleCommit(row, text)}
                              onDoubleClick={() => onOpenNote(row.id)}
                            />
                            <span className="database-table__open-slot">
                              <DatabaseOpenPill
                                text={databaseMessages.openPill}
                                ariaLabel={databaseMessages.openPillLabel(
                                  title
                                )}
                                onOpen={() => onOpenNote(row.id)}
                              />
                            </span>
                          </>
                        )}
                      </span>
                    </td>
                    {columns.map(column => (
                      <td key={column.id} data-cell-key={column.id}>
                        <DatabaseCell
                          column={column}
                          value={row.properties[column.id]}
                          isInvalid={row.invalidColumnIds.includes(column.id)}
                          ariaLabel={databaseMessages.cellLabel(column.name)}
                          readOnlyText={computedText(row, column)}
                          onCommit={value =>
                            void actions.setCell(row, column, value)
                          }
                          onInvalidInput={() =>
                            actions.reportNotice(databaseMessages.invalidValue)
                          }
                          onOpenLink={actions.openLink}
                          selectHandlers={selectHandlersFor(row, column)}
                        />
                      </td>
                    ))}
                    <td className="database-table__trailing" />
                  </tr>
                );
              })}
              <tr ref={newRowRef} className="database-table__new-row">
                <td colSpan={columnCount}>
                  <button
                    type="button"
                    className="database-new-page"
                    onClick={() => void handleNewRow()}
                  >
                    <Icon name="plus" size={14} aria-hidden="true" />
                    <span>{databaseMessages.newPage}</span>
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
          {renderResizeLayer()}
        </div>
      </div>
      {optionsColumn && optionsColumn.type === COLUMN_TYPES.select ? (
        <DatabaseSelectOptionsPanel
          columnName={optionsColumn.name}
          options={selectOptionsOf(optionsColumn)}
          onCreate={(name, color) =>
            void actions.createOption(database, optionsColumn, name, color)
          }
          onCreateMany={names =>
            void actions.addOptions(database, optionsColumn, names)
          }
          onRename={(name, newName) =>
            void actions.renameOption(database, optionsColumn, name, newName)
          }
          onRecolor={(name, color) =>
            void actions.recolorOption(database, optionsColumn, name, color)
          }
          onDelete={name =>
            void actions.deleteOption(database, optionsColumn, name)
          }
          onReject={reportOptionNameProblem}
          onBulkSkipped={() =>
            actions.reportNotice(databaseMessages.bulkOptionsSkipped)
          }
          onClose={() => setOptionsColumnId(null)}
        />
      ) : null}
      <MenuPopover
        triggerLabel={databaseMessages.rowMenu(
          menuRow ? menuRow.title || databaseMessages.untitledRow : ''
        )}
        entries={menuRow ? rowEntries(menuRow) : []}
        search={databaseMessages.rowMenuSearch}
        showTrigger={false}
        anchorRef={rowMenuAnchorRef}
        isOpen={menuRow !== undefined}
        onOpenChange={isOpen => {
          if (!isOpen) {
            setMenuRowId(null);
          }
        }}
      />
      <ConfirmDialog
        isOpen={rowsToDelete !== null}
        title={databaseMessages.deleteRowsConfirm.title(
          rowsToDelete?.length ?? 0
        )}
        description={databaseMessages.deleteRowsConfirm.description}
        confirmLabel={databaseMessages.deleteRowsConfirm.confirm}
        isDanger
        onConfirm={() => {
          const confirmed = rowsToDelete ?? [];
          setRowsToDelete(null);
          setSelectedIds(current => {
            const next = new Set(current);
            for (const deleted of confirmed) {
              next.delete(deleted.id);
            }
            return next;
          });
          if (confirmed.length > 0) {
            void actions.deleteRows(database.id, confirmed);
          }
        }}
        onCancel={() => setRowsToDelete(null)}
      />
      <ConfirmDialog
        isOpen={isConfirmingDelete}
        title={databaseMessages.deleteConfirm.title}
        description={databaseMessages.deleteConfirm.description}
        confirmLabel={databaseMessages.deleteConfirm.confirm}
        isDanger
        onConfirm={() => {
          setIsConfirmingDelete(false);
          void actions.deleteDatabase(database);
        }}
        onCancel={() => setIsConfirmingDelete(false)}
      />
    </div>
  );
}

/** Class of the text inputs (titles and text-like cells) Tab moves between. */
const TEXT_FIELD_CLASS = 'database-field';

/** What takes focus in a cell: its title field or its editor. */
const CELL_FOCUS_TARGET =
  '.database-row-title, .database-title-input, .database-cell input, .database-cell button';

/**
 * Focuses the first editable cell after (or before) the one holding `field`,
 * across rows. Read-only cells are skipped. False when there is none.
 */
function focusAdjacentCell(field: HTMLElement, isBackward: boolean): boolean {
  const cell = field.closest('td');
  const body = cell?.closest('tbody');
  if (!cell || !body) {
    return false;
  }
  const cells = Array.from(
    body.querySelectorAll<HTMLTableCellElement>(`tr[${ROW_ID_ATTRIBUTE}] > td`)
  );
  const step = isBackward ? -1 : 1;
  for (
    let index = cells.indexOf(cell) + step;
    index >= 0 && index < cells.length;
    index += step
  ) {
    const target = cells[index]?.querySelector<HTMLElement>(CELL_FOCUS_TARGET);
    if (target) {
      target.focus();
      return true;
    }
  }
  return false;
}
