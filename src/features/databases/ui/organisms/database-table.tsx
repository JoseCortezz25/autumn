import { useState } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import { ConfirmDialog } from '@/shared/ui/molecules/confirm-dialog';
import { MenuPopover } from '@/shared/ui/molecules/menu-popover';
import type { MenuEntry } from '@/shared/ui/molecules/menu-popover';
import type { IconName } from '@/shared/ui/atoms/icon';
import { DatabaseTextField } from '../atoms/database-text-field';
import { DatabaseCell } from '../molecules/database-cell';
import { DatabaseColumnHeader } from '../molecules/database-column-header';
import { DatabaseRenameItem } from '../molecules/database-rename-item';
import { DatabaseNotice } from '../molecules/database-notice';
import { DatabaseOptionsForm } from '../molecules/database-options-form';
import type {
  ColumnDto,
  DatabaseRowDto,
  DatabaseRowsDto
} from '../../api/database.contracts';
import type { DatabaseActions } from '../../hooks/use-database-actions';
import {
  COLUMN_TYPES,
  COLUMN_TYPE_ORDER,
  isColumnType
} from '../../model/column-value';
import type { ColumnType } from '../../model/column-value';
import { databaseMessages } from '../../messages';

export interface MoveTarget {
  id: string;
  name: string;
}

export interface DatabaseTableProps {
  snapshot: DatabaseRowsDto;
  /** Other databases shown in the same note: the only move targets. */
  moveTargets: ReadonlyArray<MoveTarget>;
  actions: DatabaseActions;
  onOpenNote: (noteId: string) => void;
}

const COLUMN_TYPE_ICONS: Record<ColumnType, IconName> = {
  text: 'typeText',
  number: 'typeNumber',
  select: 'typeSelect',
  checkbox: 'typeCheckbox',
  date: 'typeDate'
};

function typeIconFor(type: string): IconName {
  return isColumnType(type) ? COLUMN_TYPE_ICONS[type] : 'typeText';
}

function optionsFor(column: ColumnDto): string[] {
  return column.options && column.options.length > 0
    ? [...column.options]
    : [...databaseMessages.defaultColumns.statusOptions];
}

/** The database as a table: header, rows, and the add controls. */
export function DatabaseTable({
  snapshot,
  moveTargets,
  actions,
  onOpenNote
}: DatabaseTableProps) {
  const { database, rows } = snapshot;
  const [optionsColumnId, setOptionsColumnId] = useState<string | null>(null);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const optionsColumn = database.columns.find(
    column => column.id === optionsColumnId
  );

  function columnEntries(column: ColumnDto, index: number): MenuEntry[] {
    const currentType = isColumnType(column.type) ? column.type : null;
    const typeEntries: MenuEntry[] = COLUMN_TYPE_ORDER.map<MenuEntry>(type => ({
      kind: 'item',
      id: `type-${type}`,
      label: databaseMessages.typeLabels[type],
      isChecked: currentType === type,
      isDisabled: currentType === type,
      onSelect: () =>
        void actions.changeColumnType(
          database,
          column,
          type,
          type === COLUMN_TYPES.select ? optionsFor(column) : undefined
        )
    }));
    const entries: MenuEntry[] = [
      {
        kind: 'custom',
        id: 'rename',
        render: close => (
          <DatabaseRenameItem
            currentName={column.name}
            onCommit={name => void actions.renameColumn(database, column, name)}
            onDone={close}
          />
        )
      },
      { kind: 'separator', id: 'rename-separator' },
      {
        kind: 'heading',
        id: 'type-heading',
        label: databaseMessages.columnActions.changeType
      },
      ...typeEntries,
      { kind: 'separator', id: 'options-separator' }
    ];
    if (currentType === COLUMN_TYPES.select) {
      entries.push({
        kind: 'item',
        id: 'edit-options',
        label: databaseMessages.columnActions.editOptions,
        onSelect: () => setOptionsColumnId(column.id)
      });
    }
    entries.push(
      {
        kind: 'item',
        id: 'move-left',
        label: databaseMessages.columnActions.moveLeft,
        isDisabled: index === 0,
        onSelect: () => void actions.moveColumn(database, column, -1)
      },
      {
        kind: 'item',
        id: 'move-right',
        label: databaseMessages.columnActions.moveRight,
        isDisabled: index === database.columns.length - 1,
        onSelect: () => void actions.moveColumn(database, column, 1)
      },
      { kind: 'separator', id: 'delete-separator' },
      {
        kind: 'item',
        id: 'delete-column',
        label: databaseMessages.columnActions.delete,
        isDanger: true,
        onSelect: () => void actions.deleteColumn(database, column)
      }
    );
    return entries;
  }

  function addColumnEntries(): MenuEntry[] {
    return COLUMN_TYPE_ORDER.map<MenuEntry>(type => ({
      kind: 'item',
      id: `add-${type}`,
      label: databaseMessages.addColumnOf(databaseMessages.typeLabels[type]),
      onSelect: () =>
        void actions.addColumn(
          database,
          databaseMessages.newColumn,
          type,
          type === COLUMN_TYPES.select
            ? [...databaseMessages.defaultColumns.statusOptions]
            : undefined
        )
    }));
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
      isDanger: true,
      onSelect: () => setIsConfirmingDelete(true)
    }
  ];

  return (
    <div className="database-block">
      <div className="database-block__header">
        <DatabaseTextField
          className="database-block__title"
          value={database.name}
          ariaLabel={databaseMessages.databaseActions.rename}
          maxLength={200}
          onCommit={text => {
            const name = text.trim();
            if (name !== '') {
              void actions.renameDatabase(database, name);
            }
          }}
        />
        <MenuPopover
          triggerLabel={databaseMessages.databaseMenu}
          entries={databaseEntries}
        />
      </div>
      {actions.notice ? (
        <DatabaseNotice
          message={actions.notice}
          onDismiss={actions.dismissNotice}
        />
      ) : null}
      <div className="database-block__scroll">
        <table className="database-table">
          <thead>
            <tr>
              <th scope="col" className="database-table__title-head">
                {databaseMessages.titleColumn}
              </th>
              {database.columns.map((column, index) => (
                <th scope="col" key={column.id}>
                  <DatabaseColumnHeader
                    name={column.name}
                    typeIcon={typeIconFor(column.type)}
                    typeLabel={
                      isColumnType(column.type)
                        ? databaseMessages.typeLabels[column.type]
                        : column.type
                    }
                    menuLabel={databaseMessages.columnMenu(column.name)}
                    menuEntries={columnEntries(column, index)}
                  />
                </th>
              ))}
              <th scope="col" className="database-table__control">
                <MenuPopover
                  triggerLabel={databaseMessages.addColumn}
                  triggerIcon="plus"
                  triggerClassName="database-add-column"
                  entries={addColumnEntries()}
                />
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  className="database-table__empty"
                  colSpan={database.columns.length + 2}
                >
                  {databaseMessages.emptyTable}
                </td>
              </tr>
            ) : null}
            {rows.map(row => (
              <tr key={row.id}>
                <td className="database-table__title-cell">
                  <button
                    type="button"
                    className="database-row-title"
                    onClick={() => onOpenNote(row.id)}
                  >
                    {row.title || databaseMessages.untitledRow}
                  </button>
                </td>
                {database.columns.map(column => (
                  <td key={column.id}>
                    <DatabaseCell
                      column={column}
                      value={row.properties[column.id]}
                      isInvalid={row.invalidColumnIds.includes(column.id)}
                      ariaLabel={databaseMessages.cellLabel(column.name)}
                      onCommit={value =>
                        void actions.setCell(row, column, value)
                      }
                      onInvalidInput={() =>
                        actions.reportNotice(databaseMessages.invalidValue)
                      }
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
          </tbody>
        </table>
      </div>
      <div className="database-block__footer">
        <button
          type="button"
          className="database-add-row"
          onClick={() => void actions.addRow(database.id)}
        >
          <Icon name="plus" size={14} aria-hidden="true" />
          <span>{databaseMessages.addRow}</span>
        </button>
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
