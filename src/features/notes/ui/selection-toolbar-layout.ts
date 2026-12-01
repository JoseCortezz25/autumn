import type { IconName } from '@/shared/ui/atoms/icon';
import { FORMATTING_ACTIONS } from '../editor/formatting-commands';
import type { FormattingAction } from '../editor/formatting-commands';
import {
  ariaShortcutKey,
  formatShortcutKey,
  formattingShortcutKey
} from '../editor/formatting-shortcuts';
import type { FormattingShortcutId } from '../editor/formatting-shortcuts';
import type { FormatState } from '../editor/formatting-transforms';
import {
  HIGHLIGHT_COLOR_ORDER,
  isHighlightColor
} from '../editor/highlight-syntax';
import type { HighlightColor } from '../editor/highlight-syntax';
import type { SlashCommandId } from '../editor/slash-commands';
import type { ColumnLabels } from '../block-editor/extensions/columns-node';
import type { BlockMenuLabels } from './block-menu-layout';
import type {
  SelectionToolbarButton,
  SelectionToolbarMenu
} from './molecules/selection-toolbar';
import type { MenuSearch } from '@/shared/ui/molecules/menu-popover';
import type { TableMenuLabels } from './table-menu-layout';

/**
 * The selection toolbar's buttons, shared by both note editors (the
 * CodeMirror one and the block editor): three groups, their icons, which
 * format presses each, the "Label (shortcut)" tooltips with
 * `aria-keyshortcuts`, and the highlight color menu.
 */

/** Toolbar actions; each also has a formatting shortcut of the same id. */
export type ToolbarAction = FormattingAction & FormattingShortcutId;

export interface MarkdownEditorFormattingLabels {
  toolbarLabel: string;
  withShortcut: (label: string, shortcut: string) => string;
  actions: Record<ToolbarAction, string>;
  highlightColors: {
    label: string;
    colors: Record<HighlightColor, string>;
    remove: string;
    back: string;
  };
  slashCommands: Record<SlashCommandId, string>;
  columns: ColumnLabels;
  tableHeader: (column: number) => string;
  linkUrlPlaceholder: string;
  blockMenu: BlockMenuLabels;
  /** The search field of the block, row and column menus. */
  menuSearch: MenuSearch;
  tableMenu: TableMenuLabels;
}

interface ToolbarButtonSpec {
  action: ToolbarAction;
  icon: IconName;
  isActive: (formats: FormatState) => boolean;
  /** Opens the highlight color swatches instead of acting directly. */
  hasColorMenu?: boolean;
}

/** Toolbar ids of the highlight menu choices. */
const HIGHLIGHT_OPTION_PREFIX = 'highlight-color:';
export const HIGHLIGHT_REMOVE_ID = 'highlight-remove';

function highlightMenu(
  labels: MarkdownEditorFormattingLabels['highlightColors'],
  active: HighlightColor | null
): SelectionToolbarMenu {
  const swatches = HIGHLIGHT_COLOR_ORDER.map(color => ({
    id: `${HIGHLIGHT_OPTION_PREFIX}${color}`,
    label: labels.colors[color],
    isActive: active === color,
    swatch: color
  }));
  return {
    label: labels.label,
    backLabel: labels.back,
    options: active
      ? [
          ...swatches,
          {
            id: HIGHLIGHT_REMOVE_ID,
            label: labels.remove,
            isActive: false,
            icon: 'close'
          }
        ]
      : swatches
  };
}

const TOOLBAR_LAYOUT: ReadonlyArray<ReadonlyArray<ToolbarButtonSpec>> = [
  [
    { action: FORMATTING_ACTIONS.bold, icon: 'bold', isActive: f => f.bold },
    {
      action: FORMATTING_ACTIONS.italic,
      icon: 'italic',
      isActive: f => f.italic
    },
    {
      action: FORMATTING_ACTIONS.strike,
      icon: 'strikethrough',
      isActive: f => f.strike
    },
    {
      action: FORMATTING_ACTIONS.underline,
      icon: 'underline',
      isActive: f => f.underline
    },
    { action: FORMATTING_ACTIONS.code, icon: 'code', isActive: f => f.code },
    {
      action: FORMATTING_ACTIONS.highlight,
      icon: 'highlighter',
      isActive: f => f.highlight !== null,
      hasColorMenu: true
    },
    { action: FORMATTING_ACTIONS.link, icon: 'link', isActive: f => f.link }
  ],
  [
    {
      action: FORMATTING_ACTIONS.heading1,
      icon: 'heading1',
      isActive: f => f.heading === 1
    },
    {
      action: FORMATTING_ACTIONS.heading2,
      icon: 'heading2',
      isActive: f => f.heading === 2
    },
    {
      action: FORMATTING_ACTIONS.heading3,
      icon: 'heading3',
      isActive: f => f.heading === 3
    }
  ],
  [
    { action: FORMATTING_ACTIONS.quote, icon: 'quote', isActive: f => f.quote },
    {
      action: FORMATTING_ACTIONS.bulletList,
      icon: 'listBullet',
      isActive: f => f.bullet
    },
    {
      action: FORMATTING_ACTIONS.taskList,
      icon: 'listTask',
      isActive: f => f.task
    }
  ]
];

const TOOLBAR_ACTIONS: ReadonlySet<string> = new Set(
  TOOLBAR_LAYOUT.flat().map(spec => spec.action)
);

export function isToolbarAction(id: string): id is ToolbarAction {
  return TOOLBAR_ACTIONS.has(id);
}

/** The color of a highlight swatch id, or `null` for any other id. */
export function highlightColorOfAction(id: string): HighlightColor | null {
  if (!id.startsWith(HIGHLIGHT_OPTION_PREFIX)) {
    return null;
  }
  const color = id.slice(HIGHLIGHT_OPTION_PREFIX.length);
  return isHighlightColor(color) ? color : null;
}

/**
 * The toolbar's button groups for the formats at the selection. With
 * `isInlineOnly` (a selection in a table cell) only the first group, the
 * inline formats and the link, shows: blocks cannot change there.
 */
export function selectionToolbarGroups(
  formats: FormatState,
  labels: MarkdownEditorFormattingLabels,
  isMac: boolean,
  isInlineOnly = false
): SelectionToolbarButton[][] {
  const layout = isInlineOnly ? TOOLBAR_LAYOUT.slice(0, 1) : TOOLBAR_LAYOUT;
  return layout.map(group =>
    group.map(spec => {
      const key = formattingShortcutKey(spec.action);
      return {
        id: spec.action,
        label: labels.actions[spec.action],
        shortcut: key ? formatShortcutKey(key, isMac) : '',
        ariaKeyShortcuts: key ? ariaShortcutKey(key, isMac) : '',
        icon: spec.icon,
        isActive: spec.isActive(formats),
        menu: spec.hasColorMenu
          ? highlightMenu(labels.highlightColors, formats.highlight)
          : undefined
      };
    })
  );
}
