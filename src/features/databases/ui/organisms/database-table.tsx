import { useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/shared/ui/atoms/button';
import { Icon } from '@/shared/ui/atoms/icon';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { ConfirmDialog } from '@/shared/ui/molecules/confirm-dialog';
import { MenuPopover } from '@/shared/ui/molecules/menu-popover';
import type {
  MenuEntry,
  MenuLeafEntry
} from '@/shared/ui/molecules/menu-popover';
import { formatNoteCreatedAt } from '@/shared/i18n/format-timestamp';
import { ColumnTypeIcon, columnTypeIconName } from '../atoms/column-type-icon';
import { DatabaseColumnResizeHandle } from '../atoms/database-column-resize-handle';
import { DatabaseTextField } from '../atoms/database-text-field';
import { DatabaseTitleInput } from '../atoms/database-title-input';
import { DatabaseAddPropertyPanel } from '../molecules/database-add-property-panel';
import { DatabaseCell } from '../molecules/database-cell';
import type { DatabaseSelectOptionHandlers } from '../molecules/database-select-cell';
import { DatabaseColumnHeader } from '../molecules/database-column-header';
import { DatabaseNotice } from '../molecules/database-notice';
import { DatabaseOptionsForm } from '../molecules/database-options-form';
import { DatabasePropertyNameField } from '../molecules/database-property-name-field';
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
import { insertionIndex, placeColumnId } from '../../model/column-order';
import {
  duplicateColumnName,
  resolveNewColumnName
} from '../../model/column-rename';
import {
  COLUMN_TYPES,
  COLUMN_TYPE_ORDER,
  isColumnType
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
import { columnTypeLabel, databaseMessages } from '../../messages';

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
/** Room for the last column ("Add property" header, row menus). */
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
 * then the table. Rows show in the view's sort (or creation order), hidden
 * columns are left out, and every change goes through `actions`.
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
  /** A new row whose title is being typed. */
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
      onEditProperty: () => setOptionsColumnId(column.id)
    };
  }

  async function handleNewRow() {
    const created = await actions.addRow(database.id);
    if (created) {
      setEditingTitleRowId(created.id);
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

  function rowEntries(row: DatabaseRowDto): MenuEntry[] {
    const targets: MenuEntry[] = moveTargets
      .filter(target => target.id !== database.id)
      .map<MenuEntry>(target => ({
        kind: 'item',
        id: `move-${target.id}`,
        label: target.name,
        onSelect: () => void actions.moveRow(row, target.id)
      }));
    return [
      {
        kind: 'item',
        id: 'open',
        label: databaseMessages.rowActions.openAsNote,
        onSelect: () => onOpenNote(row.id)
      },
      {
        kind: 'item',
        id: 'unlink',
        label: databaseMessages.rowActions.unlink,
        onSelect: () => void actions.unlinkRow(row)
      },
      { kind: 'separator', id: 'move-separator' },
      {
        kind: 'heading',
        id: 'move-heading',
        label: databaseMessages.rowActions.moveHeading
      },
      ...(targets.length > 0
        ? targets
        : [
            {
              kind: 'item' as const,
              id: 'no-targets',
              label: databaseMessages.rowActions.noTargets,
              isDisabled: true,
              onSelect: () => undefined
            }
          ])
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

  return (
    <div className="database-block">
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
      {actions.notice ? (
        <DatabaseNotice
          message={actions.notice}
          onDismiss={actions.dismissNotice}
        />
      ) : null}
      <div className="database-block__scroll">
        <div className="database-table__frame">
          <table className="database-table" style={{ width: tableWidth }}>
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
            <tbody>
              {rows.map(row => (
                <tr key={row.id}>
                  <td className="database-table__title-cell">
                    {editingTitleRowId === row.id ? (
                      <DatabaseTitleInput
                        ariaLabel={databaseMessages.rowTitleLabel}
                        placeholder={databaseMessages.untitledRow}
                        maxLength={MAX_ROW_TITLE_CHARS}
                        onCommit={text => handleRowTitleCommit(row, text)}
                        onCancel={() => setEditingTitleRowId(null)}
                      />
                    ) : (
                      <button
                        type="button"
                        className="database-row-title"
                        onClick={() => onOpenNote(row.id)}
                      >
                        {row.title || databaseMessages.untitledRow}
                      </button>
                    )}
                  </td>
                  {columns.map(column => (
                    <td key={column.id}>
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
                  <td className="database-table__control">
                    <MenuPopover
                      triggerLabel={databaseMessages.rowMenu(
                        row.title || databaseMessages.untitledRow
                      )}
                      entries={rowEntries(row)}
                    />
                  </td>
                </tr>
              ))}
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
        <DatabaseOptionsForm
          initialOptions={optionsColumn.options ?? []}
          onSave={options => {
            setOptionsColumnId(null);
            void actions.updateOptions(database, optionsColumn, options);
          }}
          onCancel={() => setOptionsColumnId(null)}
        />
      ) : null}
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
