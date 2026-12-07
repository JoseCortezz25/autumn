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
import { getLastTextColor } from '../editor/last-text-color';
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
 * `aria-keyshortcuts`, and the highlight and text color menus.
 */

/** Toolbar actions; each also has a formatting shortcut of the same id. */
export type ToolbarAction = FormattingAction & FormattingShortcutId;

interface ColorMenuLabels {
  label: string;
  colors: Record<HighlightColor, string>;
  remove: string;
  back: string;
}

export interface MarkdownEditorFormattingLabels {
  toolbarLabel: string;
  withShortcut: (label: string, shortcut: string) => string;
  actions: Record<ToolbarAction, string>;
  highlightColors: ColorMenuLabels;
  textColors: ColorMenuLabels;
  slashCommands: Record<SlashCommandId, string>;
  columns: ColumnLabels;
  tableHeader: (column: number) => string;
  linkUrlPlaceholder: string;
  blockMenu: BlockMenuLabels;
  /** The search field of the block, row and column menus. */
  menuSearch: MenuSearch;
  tableMenu: TableMenuLabels;
}

/** The text color button: it only opens its menu (no shortcut). */
export const TEXT_COLOR_BUTTON_ID = 'textColor';

const COLOR_MENUS = {
  highlight: 'highlight',
  textColor: 'textColor'
} as const;

type ColorMenu = (typeof COLOR_MENUS)[keyof typeof COLOR_MENUS];

interface ToolbarButtonSpec {
  action: ToolbarAction | typeof TEXT_COLOR_BUTTON_ID;
  icon: IconName;
  isActive: (formats: FormatState) => boolean;
  /** Opens a color menu's swatches instead of acting directly. */
  colorMenu?: ColorMenu;
}

/** Toolbar ids of the highlight menu choices. */
const HIGHLIGHT_OPTION_PREFIX = 'highlight-color:';
export const HIGHLIGHT_REMOVE_ID = 'highlight-remove';

/** Toolbar ids of the text color menu choices. */
const TEXT_COLOR_OPTION_PREFIX = 'text-color:';
export const TEXT_COLOR_REMOVE_ID = 'text-color-remove';

interface ColorMenuSpec {
  optionPrefix: string;
  removeId: string;
  /** Swatch tone of `color` (`selection-toolbar__swatch--<tone>`). */
  swatch: (color: HighlightColor) => string;
  labels: (labels: MarkdownEditorFormattingLabels) => ColorMenuLabels;
  active: (formats: FormatState) => HighlightColor | null;
  /** Color the button shows under its glyph, if any. */
  accent: () => HighlightColor | null;
}

const COLOR_MENU_SPECS: Record<ColorMenu, ColorMenuSpec> = {
  highlight: {
    optionPrefix: HIGHLIGHT_OPTION_PREFIX,
    removeId: HIGHLIGHT_REMOVE_ID,
    swatch: color => color,
    labels: labels => labels.highlightColors,
    active: formats => formats.highlight,
    accent: () => null
  },
  textColor: {
    optionPrefix: TEXT_COLOR_OPTION_PREFIX,
    removeId: TEXT_COLOR_REMOVE_ID,
    swatch: color => `text-${color}`,
    labels: labels => labels.textColors,
    active: formats => formats.textColor,
    accent: getLastTextColor
  }
};

function colorMenu(
  spec: ColorMenuSpec,
  labels: ColorMenuLabels,
  active: HighlightColor | null
): SelectionToolbarMenu {
  const swatches = HIGHLIGHT_COLOR_ORDER.map(color => ({
    id: `${spec.optionPrefix}${color}`,
    label: labels.colors[color],
    isActive: active === color,
    swatch: spec.swatch(color)
  }));
  return {
    label: labels.label,
    backLabel: labels.back,
    options: active
      ? [
          ...swatches,
          {
            id: spec.removeId,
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
      colorMenu: COLOR_MENUS.highlight
    },
    {
      action: TEXT_COLOR_BUTTON_ID,
      icon: 'textColor',
      isActive: f => f.textColor !== null,
      colorMenu: COLOR_MENUS.textColor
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
  TOOLBAR_LAYOUT.flat()
    .map(spec => spec.action)
    .filter(action => action !== TEXT_COLOR_BUTTON_ID)
);

export function isToolbarAction(id: string): id is ToolbarAction {
  return TOOLBAR_ACTIONS.has(id);
}

function colorOfOption(id: string, prefix: string): HighlightColor | null {
  if (!id.startsWith(prefix)) {
    return null;
  }
  const color = id.slice(prefix.length);
  return isHighlightColor(color) ? color : null;
}

/** The color of a highlight swatch id, or `null` for any other id. */
export function highlightColorOfAction(id: string): HighlightColor | null {
  return colorOfOption(id, HIGHLIGHT_OPTION_PREFIX);
}

/** The color of a text color swatch id, or `null` for any other id. */
export function textColorOfAction(id: string): HighlightColor | null {
  return colorOfOption(id, TEXT_COLOR_OPTION_PREFIX);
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
      const { action } = spec;
      const key =
        action === TEXT_COLOR_BUTTON_ID ? null : formattingShortcutKey(action);
      const menuSpec = spec.colorMenu ? COLOR_MENU_SPECS[spec.colorMenu] : null;
      const accent = menuSpec?.accent() ?? null;
      return {
        id: action,
        label:
          action === TEXT_COLOR_BUTTON_ID
            ? labels.textColors.label
            : labels.actions[action],
        shortcut: key ? formatShortcutKey(key, isMac) : '',
        ariaKeyShortcuts: key ? ariaShortcutKey(key, isMac) : '',
        icon: spec.icon,
        isActive: spec.isActive(formats),
        menu: menuSpec
          ? colorMenu(
              menuSpec,
              menuSpec.labels(labels),
              menuSpec.active(formats)
            )
          : undefined,
        accent: menuSpec && accent ? menuSpec.swatch(accent) : undefined
      };
    })
  );
}
