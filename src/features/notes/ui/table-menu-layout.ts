import type {
  MenuEntry,
  MenuLeafEntry
} from '@/shared/ui/molecules/menu-popover';
import {
  TABLE_AXES,
  TABLE_SIDES
} from '../block-editor/extensions/table-structure';
import type {
  TableAxis,
  TableSide
} from '../block-editor/extensions/table-structure';
import { TABLE_TINT_ORDER } from '../model/table-style';
import type { TableTint } from '../model/table-style';

/**
 * The row and column menus of a block editor table (Notion's simple
 * table): the header row / header column switch, Color › (the highlight
 * palette and Default), insert on either side, Duplicate, Clear contents
 * and Delete. The menu opens with a search field (`MenuPopover`'s
 * `search`), so its items carry no headings.
 */

export interface TableMenuLabels {
  rowMenu: string;
  columnMenu: string;
  rowHandle: string;
  rowHandleTitle: (shortcut: string) => string;
  columnHandle: string;
  columnHandleTitle: (shortcut: string) => string;
  headerRow: string;
  headerColumn: string;
  color: string;
  defaultColor: string;
  colors: Record<TableTint, string>;
  insertAbove: string;
  insertBelow: string;
  insertLeft: string;
  insertRight: string;
  duplicate: string;
  clearContents: string;
  delete: string;
}

export const TABLE_MENU_ACTIONS = {
  toggleHeader: 'toggleHeader',
  tint: 'tint',
  insert: 'insert',
  duplicate: 'duplicate',
  clear: 'clear',
  delete: 'delete'
} as const;

export type TableMenuAction =
  | { type: typeof TABLE_MENU_ACTIONS.toggleHeader }
  | { type: typeof TABLE_MENU_ACTIONS.tint; tint: TableTint | null }
  | { type: typeof TABLE_MENU_ACTIONS.insert; side: TableSide }
  | {
      type:
        | typeof TABLE_MENU_ACTIONS.duplicate
        | typeof TABLE_MENU_ACTIONS.clear
        | typeof TABLE_MENU_ACTIONS.delete;
    };

/** What a row's or column's menu shows. */
export interface TableMenuModel {
  axis: TableAxis;
  /** The header row (row menu) / header column (column menu) is on. */
  isHeaderOn: boolean;
  /** The row's / column's tint. */
  tint: TableTint | null;
}

/** CSS color of a tint's swatch (the palette's background token). */
export function tintSwatch(tint: TableTint): string {
  return `var(--color-highlight-${tint}-bg)`;
}

/** The menu's entries; `onAction` runs the chosen one. */
export function tableMenuEntries(
  model: TableMenuModel,
  labels: TableMenuLabels,
  onAction: (action: TableMenuAction) => void
): MenuEntry[] {
  const isRow = model.axis === TABLE_AXES.row;
  return [
    {
      kind: 'item',
      id: TABLE_MENU_ACTIONS.toggleHeader,
      label: isRow ? labels.headerRow : labels.headerColumn,
      icon: isRow ? 'headerRow' : 'headerColumn',
      isSwitchOn: model.isHeaderOn,
      keepsOpen: true,
      onSelect: () => onAction({ type: TABLE_MENU_ACTIONS.toggleHeader })
    },
    {
      kind: 'submenu',
      id: TABLE_MENU_ACTIONS.tint,
      label: labels.color,
      icon: 'paint',
      entries: [
        {
          kind: 'item',
          id: `${TABLE_MENU_ACTIONS.tint}:default`,
          label: labels.defaultColor,
          isChecked: model.tint === null,
          onSelect: () =>
            onAction({ type: TABLE_MENU_ACTIONS.tint, tint: null })
        },
        ...TABLE_TINT_ORDER.map((tint): MenuLeafEntry => ({
          kind: 'item',
          id: `${TABLE_MENU_ACTIONS.tint}:${tint}`,
          label: labels.colors[tint],
          swatch: tintSwatch(tint),
          isChecked: model.tint === tint,
          onSelect: () => onAction({ type: TABLE_MENU_ACTIONS.tint, tint })
        }))
      ]
    },
    {
      kind: 'item',
      id: `${TABLE_MENU_ACTIONS.insert}:${TABLE_SIDES.before}`,
      label: isRow ? labels.insertAbove : labels.insertLeft,
      icon: isRow ? 'arrowUp' : 'insertLeft',
      onSelect: () =>
        onAction({ type: TABLE_MENU_ACTIONS.insert, side: TABLE_SIDES.before })
    },
    {
      kind: 'item',
      id: `${TABLE_MENU_ACTIONS.insert}:${TABLE_SIDES.after}`,
      label: isRow ? labels.insertBelow : labels.insertRight,
      icon: isRow ? 'arrowDown' : 'insertRight',
      onSelect: () =>
        onAction({ type: TABLE_MENU_ACTIONS.insert, side: TABLE_SIDES.after })
    },
    {
      kind: 'item',
      id: TABLE_MENU_ACTIONS.duplicate,
      label: labels.duplicate,
      icon: 'copy',
      onSelect: () => onAction({ type: TABLE_MENU_ACTIONS.duplicate })
    },
    {
      kind: 'item',
      id: TABLE_MENU_ACTIONS.clear,
      label: labels.clearContents,
      icon: 'clear',
      onSelect: () => onAction({ type: TABLE_MENU_ACTIONS.clear })
    },
    { kind: 'separator', id: 'delete-separator' },
    {
      kind: 'item',
      id: TABLE_MENU_ACTIONS.delete,
      label: labels.delete,
      icon: 'trash',
      isDanger: true,
      onSelect: () => onAction({ type: TABLE_MENU_ACTIONS.delete })
    }
  ];
}
