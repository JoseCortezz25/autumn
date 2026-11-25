import type { IconName } from '@/shared/ui/atoms/icon';
import type {
  MenuEntry,
  MenuItemEntry
} from '@/shared/ui/molecules/menu-popover';
import { LINE_KEYS } from '../block-editor/block-lines';
import { TURN_INTO_KINDS } from '../block-editor/block-turn-into';
import { BLOCK_MENU_KEYS } from '../block-editor/extensions/block-handle';
import type {
  TurnIntoChoice,
  TurnIntoKind
} from '../block-editor/block-turn-into';
import {
  FORMATTING_SHORTCUT_IDS,
  ariaShortcutKey,
  formatShortcutKey,
  formattingShortcutKey
} from '../editor/formatting-shortcuts';

/**
 * The block menu (⋮⋮ click, `⇧F10`): "Turn into" with the kinds the block
 * can become, then Duplicate, Move up, Move down and Delete, each with the
 * key that does the same from the text (the line keys of §25.6), and for a
 * block in a column, Delete columns (the whole layout).
 */

export interface BlockMenuLabels {
  add: string;
  addTitle: (isMac: boolean) => string;
  handle: string;
  handleTitle: (shortcut: string) => string;
  menu: string;
  turnInto: string;
  kinds: Record<TurnIntoKind, string>;
  duplicate: string;
  moveUp: string;
  moveDown: string;
  delete: string;
  deleteColumns: string;
}

export const BLOCK_MENU_ACTIONS = {
  turnInto: 'turnInto',
  duplicate: 'duplicate',
  moveUp: 'moveUp',
  moveDown: 'moveDown',
  delete: 'delete',
  deleteColumns: 'deleteColumns'
} as const;

export type BlockMenuAction =
  | { type: typeof BLOCK_MENU_ACTIONS.turnInto; kind: TurnIntoKind }
  | {
      type: Exclude<
        (typeof BLOCK_MENU_ACTIONS)[keyof typeof BLOCK_MENU_ACTIONS],
        typeof BLOCK_MENU_ACTIONS.turnInto
      >;
    };

/** What the menu offers for one block. */
export interface BlockMenuModel {
  choices: ReadonlyArray<TurnIntoChoice>;
  canMoveUp: boolean;
  canMoveDown: boolean;
  /** The block is in a column: the whole layout can be deleted too. */
  isInColumns: boolean;
}

/** The key that opens the block menu from the text. */
export const BLOCK_MENU_KEY = BLOCK_MENU_KEYS[0];

const KIND_ICONS: Record<TurnIntoKind, IconName> = {
  text: 'typeText',
  heading1: 'heading1',
  heading2: 'heading2',
  heading3: 'heading3',
  bulletList: 'listBullet',
  orderedList: 'listOrdered',
  taskList: 'listTask',
  quote: 'quote',
  codeBlock: 'code',
  callout: 'lightbulb'
};

const ids = FORMATTING_SHORTCUT_IDS;

/** The formatting shortcut that makes the same kind, when there is one. */
const KIND_SHORTCUTS: Partial<Record<TurnIntoKind, string>> = {
  [TURN_INTO_KINDS.heading1]: formattingShortcutKey(ids.heading1),
  [TURN_INTO_KINDS.heading2]: formattingShortcutKey(ids.heading2),
  [TURN_INTO_KINDS.heading3]: formattingShortcutKey(ids.heading3),
  [TURN_INTO_KINDS.bulletList]: formattingShortcutKey(ids.bulletList),
  [TURN_INTO_KINDS.orderedList]: formattingShortcutKey(ids.orderedList),
  [TURN_INTO_KINDS.taskList]: formattingShortcutKey(ids.taskList),
  [TURN_INTO_KINDS.quote]: formattingShortcutKey(ids.quote)
};

function shortcutProps(
  key: string | undefined,
  isMac: boolean
): Pick<MenuItemEntry, 'shortcut' | 'ariaKeyShortcuts'> {
  return key
    ? {
        shortcut: formatShortcutKey(key, isMac),
        ariaKeyShortcuts: ariaShortcutKey(key, isMac)
      }
    : {};
}

/** The block menu's entries; `onAction` runs the chosen one. */
export function blockMenuEntries(
  model: BlockMenuModel,
  labels: BlockMenuLabels,
  isMac: boolean,
  onAction: (action: BlockMenuAction) => void
): MenuEntry[] {
  const entries: MenuEntry[] = [];
  if (model.choices.length > 0) {
    entries.push(
      {
        kind: 'submenu',
        id: BLOCK_MENU_ACTIONS.turnInto,
        label: labels.turnInto,
        icon: 'refresh',
        entries: model.choices.map(choice => ({
          kind: 'item',
          id: `${BLOCK_MENU_ACTIONS.turnInto}:${choice.kind}`,
          label: labels.kinds[choice.kind],
          icon: KIND_ICONS[choice.kind],
          isChecked: choice.isCurrent,
          ...shortcutProps(KIND_SHORTCUTS[choice.kind], isMac),
          onSelect: () =>
            onAction({ type: BLOCK_MENU_ACTIONS.turnInto, kind: choice.kind })
        }))
      },
      { kind: 'separator', id: 'turnInto-separator' }
    );
  }
  entries.push(
    {
      kind: 'item',
      id: BLOCK_MENU_ACTIONS.duplicate,
      label: labels.duplicate,
      icon: 'copy',
      ...shortcutProps(LINE_KEYS.copyDown, isMac),
      onSelect: () => onAction({ type: BLOCK_MENU_ACTIONS.duplicate })
    },
    {
      kind: 'item',
      id: BLOCK_MENU_ACTIONS.moveUp,
      label: labels.moveUp,
      icon: 'arrowUp',
      isDisabled: !model.canMoveUp,
      ...shortcutProps(LINE_KEYS.moveUp, isMac),
      onSelect: () => onAction({ type: BLOCK_MENU_ACTIONS.moveUp })
    },
    {
      kind: 'item',
      id: BLOCK_MENU_ACTIONS.moveDown,
      label: labels.moveDown,
      icon: 'arrowDown',
      isDisabled: !model.canMoveDown,
      ...shortcutProps(LINE_KEYS.moveDown, isMac),
      onSelect: () => onAction({ type: BLOCK_MENU_ACTIONS.moveDown })
    },
    { kind: 'separator', id: 'delete-separator' },
    {
      kind: 'item',
      id: BLOCK_MENU_ACTIONS.delete,
      label: labels.delete,
      icon: 'trash',
      isDanger: true,
      ...shortcutProps(LINE_KEYS.delete, isMac),
      onSelect: () => onAction({ type: BLOCK_MENU_ACTIONS.delete })
    }
  );
  if (model.isInColumns) {
    entries.push({
      kind: 'item',
      id: BLOCK_MENU_ACTIONS.deleteColumns,
      label: labels.deleteColumns,
      icon: 'columns2',
      isDanger: true,
      onSelect: () => onAction({ type: BLOCK_MENU_ACTIONS.deleteColumns })
    });
  }
  return entries;
}
