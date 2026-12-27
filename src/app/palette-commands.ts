import { commandPaletteMessages } from '@/features/command-palette/messages';
import type {
  PaletteCommand,
  PaletteNote,
  PaletteSource
} from '@/features/command-palette/model/palette-items';
import type { NoteSummaryDto } from '@/features/notes/api/note.contracts';
import { EDITOR_MODES } from '@/features/notes/model/editor-mode';
import type { EditorMode } from '@/features/notes/model/editor-mode';
import { THEME_MODES } from '@/features/theme/model/theme-mode';
import type { ThemeMode } from '@/features/theme/model/theme-mode';
import { PANE_SIDES } from '@/features/tabs/model/tab-layout';
import type { PaneSide } from '@/features/tabs/model/tab-layout';
import { SHORTCUT_IDS, shortcutLabel } from './app-shortcuts';

/**
 * The commands the app shell offers in the command palette, built from the
 * current UI state. Shortcuts come from `APP_SHORTCUTS`, so the palette shows
 * the same keys as tooltips and Settings → Shortcuts.
 */

export const PALETTE_COMMAND_IDS = {
  home: 'home',
  graph: 'graph',
  settings: 'settings',
  newNote: 'newNote',
  newNoteInGroup: 'newNoteInGroup',
  newGroup: 'newGroup',
  toggleSidebar: 'toggleSidebar',
  toggleEditorMode: 'toggleEditorMode',
  findInNote: 'findInNote',
  toggleFullWidth: 'toggleFullWidth',
  themeLight: 'themeLight',
  themeDark: 'themeDark',
  themeSystem: 'themeSystem',
  exportNote: 'exportNote',
  exportNotePdf: 'exportNotePdf',
  pinNote: 'pinNote',
  unpinNote: 'unpinNote',
  reloadNotes: 'reloadNotes',
  toggleSplit: 'toggleSplit',
  nextTab: 'nextTab',
  previousTab: 'previousTab',
  closeTab: 'closeTab',
  reopenClosedTab: 'reopenClosedTab',
  focusLeftPane: 'focusLeftPane',
  focusRightPane: 'focusRightPane',
  moveTabLeft: 'moveTabLeft',
  moveTabRight: 'moveTabRight',
  mergePanes: 'mergePanes',
  toggleLeaves: 'toggleLeaves',
  zoomIn: 'zoomIn',
  zoomOut: 'zoomOut',
  resetZoom: 'resetZoom',
  checkForUpdates: 'checkForUpdates'
} as const;

export type PaletteCommandId =
  (typeof PALETTE_COMMAND_IDS)[keyof typeof PALETTE_COMMAND_IDS];

export function isPaletteCommandId(value: string): value is PaletteCommandId {
  return (Object.values(PALETTE_COMMAND_IDS) as string[]).includes(value);
}

/** Theme each theme command selects. */
export const PALETTE_THEME_COMMANDS: Readonly<
  Record<
    | typeof PALETTE_COMMAND_IDS.themeLight
    | typeof PALETTE_COMMAND_IDS.themeDark
    | typeof PALETTE_COMMAND_IDS.themeSystem,
    ThemeMode
  >
> = {
  themeLight: THEME_MODES.light,
  themeDark: THEME_MODES.dark,
  themeSystem: THEME_MODES.system
};

export interface PaletteCommandState {
  isMac: boolean;
  isHome: boolean;
  isGraphOpen: boolean;
  isSidebarCollapsed: boolean;
  hasOpenNote: boolean;
  /** The open (focused) note is pinned: the palette offers to unpin it. */
  isOpenNotePinned: boolean;
  /** The open (focused) note uses the whole page width. */
  isOpenNoteFullWidth: boolean;
  /** A note is open and the editing-mode setting allows Raw/Live. */
  canToggleEditorMode: boolean;
  editorMode: EditorMode;
  themeMode: ThemeMode;
  /** Group a "New note" (Cmd+N) lands in, when it is not Ungrouped. */
  newNoteGroupName: string | null;
  /** The main area shows a split pair (the toggle offers to close it). */
  isSplitView: boolean;
  /** The split toggle applies (two open notes, or a split to close). */
  canToggleSplit: boolean;
  /** The falling-leaves ambience is on. */
  isLeavesOn: boolean;
  /** Open tabs (split halves count one each). */
  tabCount: number;
  /** A tab is active (Close tab applies). */
  hasActiveTab: boolean;
  /** A closed tab can be reopened. */
  canReopenClosedTab: boolean;
  /** Side of the visible split the focused pane is on (`null`: no split). */
  focusedPaneSide: PaneSide | null;
  /** Some split pair exists, shown or not (Merge all split panes applies). */
  hasSplits: boolean;
  /** Current app zoom percentage (`100` at default). */
  zoomPercent?: number;
}

export function buildPaletteCommands(
  state: PaletteCommandState
): Pick<PaletteSource, 'navigation' | 'actions'> {
  const labels = commandPaletteMessages.commands;
  const keywords = commandPaletteMessages.keywords;
  const shortcut = (id: (typeof SHORTCUT_IDS)[keyof typeof SHORTCUT_IDS]) =>
    shortcutLabel(id, state.isMac);
  const current = commandPaletteMessages.current;

  const navigation: PaletteCommand[] = [
    {
      id: PALETTE_COMMAND_IDS.home,
      label: labels.home,
      icon: 'home',
      hint: state.isHome ? current : undefined,
      shortcut: shortcut(SHORTCUT_IDS.goHome),
      keywords: keywords.home
    },
    {
      id: PALETTE_COMMAND_IDS.graph,
      label: state.isGraphOpen ? labels.closeGraph : labels.graph,
      icon: 'graph',
      shortcut: shortcut(SHORTCUT_IDS.toggleGraph),
      keywords: keywords.graph
    },
    {
      id: PALETTE_COMMAND_IDS.settings,
      label: labels.settings,
      icon: 'settings',
      shortcut: shortcut(SHORTCUT_IDS.openSettings),
      keywords: keywords.settings
    }
  ];

  const newNoteCommands: PaletteCommand[] = state.newNoteGroupName
    ? [
        {
          id: PALETTE_COMMAND_IDS.newNoteInGroup,
          label: labels.newNoteInGroup(state.newNoteGroupName),
          icon: 'plus',
          shortcut: shortcut(SHORTCUT_IDS.newNote),
          keywords: keywords.newNote
        },
        {
          id: PALETTE_COMMAND_IDS.newNote,
          label: labels.newNote,
          icon: 'plus',
          keywords: keywords.newNote
        }
      ]
    : [
        {
          id: PALETTE_COMMAND_IDS.newNote,
          label: labels.newNote,
          icon: 'plus',
          shortcut: shortcut(SHORTCUT_IDS.newNote),
          keywords: keywords.newNote
        }
      ];

  const editorModeCommand: PaletteCommand[] = state.canToggleEditorMode
    ? [
        {
          id: PALETTE_COMMAND_IDS.toggleEditorMode,
          label:
            state.editorMode === EDITOR_MODES.raw
              ? labels.switchToLive
              : labels.switchToRaw,
          icon: state.editorMode === EDITOR_MODES.raw ? 'eye' : 'code',
          shortcut: shortcut(SHORTCUT_IDS.toggleEditorMode),
          keywords: keywords.editorMode
        }
      ]
    : [];

  // Find needs a visible editor: an open note, not covered by the graph.
  const findCommand: PaletteCommand[] =
    state.hasOpenNote && !state.isGraphOpen
      ? [
          {
            id: PALETTE_COMMAND_IDS.findInNote,
            label: labels.findInNote,
            icon: 'search',
            shortcut: shortcut(SHORTCUT_IDS.findInNote),
            keywords: keywords.findInNote
          }
        ]
      : [];

  // Only while the note it changes is on screen, like Find.
  const pageWidthCommand: PaletteCommand[] =
    state.hasOpenNote && !state.isGraphOpen
      ? [
          {
            id: PALETTE_COMMAND_IDS.toggleFullWidth,
            label: state.isOpenNoteFullWidth
              ? labels.normalWidth
              : labels.fullWidth,
            icon: 'fitWidth',
            keywords: keywords.pageWidth
          }
        ]
      : [];

  const themeChoices = [
    {
      id: PALETTE_COMMAND_IDS.themeLight,
      label: labels.themeLight,
      icon: 'sun'
    },
    {
      id: PALETTE_COMMAND_IDS.themeDark,
      label: labels.themeDark,
      icon: 'moon'
    },
    {
      id: PALETTE_COMMAND_IDS.themeSystem,
      label: labels.themeSystem,
      icon: 'monitor'
    }
  ] as const;
  const themeCommands: PaletteCommand[] = themeChoices.map(command => ({
    ...command,
    hint:
      PALETTE_THEME_COMMANDS[command.id] === state.themeMode
        ? current
        : undefined,
    keywords: keywords.theme
  }));

  // Tabs only hold notes: the split toggle shows only when it can apply.
  const splitCommand: PaletteCommand[] = state.canToggleSplit
    ? [
        {
          id: PALETTE_COMMAND_IDS.toggleSplit,
          label: state.isSplitView ? labels.closeSplit : labels.splitView,
          icon: state.isSplitView ? 'unsplit' : 'splitView',
          keywords: keywords.splitView
        }
      ]
    : [];

  const tabCommands: PaletteCommand[] = [];
  if (state.tabCount > 1) {
    tabCommands.push(
      {
        id: PALETTE_COMMAND_IDS.nextTab,
        label: labels.nextTab,
        icon: 'chevronRight',
        shortcut: shortcut(SHORTCUT_IDS.nextTab),
        keywords: keywords.switchTab
      },
      {
        id: PALETTE_COMMAND_IDS.previousTab,
        label: labels.previousTab,
        icon: 'chevronLeft',
        shortcut: shortcut(SHORTCUT_IDS.previousTab),
        keywords: keywords.switchTab
      }
    );
  }
  if (state.hasActiveTab) {
    tabCommands.push({
      id: PALETTE_COMMAND_IDS.closeTab,
      label: labels.closeTab,
      icon: 'close',
      shortcut: shortcut(SHORTCUT_IDS.closeTab),
      keywords: keywords.closeTab
    });
  }
  if (state.canReopenClosedTab) {
    tabCommands.push({
      id: PALETTE_COMMAND_IDS.reopenClosedTab,
      label: labels.reopenClosedTab,
      icon: 'refresh',
      shortcut: shortcut(SHORTCUT_IDS.reopenClosedTab),
      keywords: keywords.reopenClosedTab
    });
  }

  // With a split shown: focus the other pane, or move the tab into it (which
  // merges the split). Without one: open the tab in a new split on a side.
  const paneCommands: PaletteCommand[] =
    state.focusedPaneSide === null
      ? state.canToggleSplit
        ? [
            {
              id: PALETTE_COMMAND_IDS.moveTabRight,
              label: labels.splitRight,
              icon: 'splitView',
              shortcut: shortcut(SHORTCUT_IDS.moveTabRight),
              keywords: keywords.splitView
            },
            {
              id: PALETTE_COMMAND_IDS.moveTabLeft,
              label: labels.splitLeft,
              icon: 'splitView',
              shortcut: shortcut(SHORTCUT_IDS.moveTabLeft),
              keywords: keywords.splitView
            }
          ]
        : []
      : state.focusedPaneSide === PANE_SIDES.start
        ? [
            {
              id: PALETTE_COMMAND_IDS.focusRightPane,
              label: labels.focusRightPane,
              icon: 'splitView',
              shortcut: shortcut(SHORTCUT_IDS.focusRightPane),
              keywords: keywords.pane
            },
            {
              id: PALETTE_COMMAND_IDS.moveTabRight,
              label: labels.moveTabRight,
              icon: 'unsplit',
              shortcut: shortcut(SHORTCUT_IDS.moveTabRight),
              keywords: keywords.pane
            }
          ]
        : [
            {
              id: PALETTE_COMMAND_IDS.focusLeftPane,
              label: labels.focusLeftPane,
              icon: 'splitView',
              shortcut: shortcut(SHORTCUT_IDS.focusLeftPane),
              keywords: keywords.pane
            },
            {
              id: PALETTE_COMMAND_IDS.moveTabLeft,
              label: labels.moveTabLeft,
              icon: 'unsplit',
              shortcut: shortcut(SHORTCUT_IDS.moveTabLeft),
              keywords: keywords.pane
            }
          ];

  const mergeCommand: PaletteCommand[] = state.hasSplits
    ? [
        {
          id: PALETTE_COMMAND_IDS.mergePanes,
          label: labels.mergePanes,
          icon: 'unsplit',
          keywords: keywords.mergePanes
        }
      ]
    : [];

  const exportCommand: PaletteCommand[] = state.hasOpenNote
    ? [
        {
          id: PALETTE_COMMAND_IDS.exportNote,
          label: labels.exportNote,
          icon: 'download',
          keywords: keywords.exportNote
        },
        {
          id: PALETTE_COMMAND_IDS.exportNotePdf,
          label: labels.exportNotePdf,
          icon: 'fileDownload',
          keywords: keywords.exportNotePdf
        }
      ]
    : [];

  // Pin or unpin the focused note, whichever applies.
  const pinCommand: PaletteCommand[] = state.hasOpenNote
    ? [
        state.isOpenNotePinned
          ? {
              id: PALETTE_COMMAND_IDS.unpinNote,
              label: labels.unpinNote,
              icon: 'pin',
              keywords: keywords.pinNote
            }
          : {
              id: PALETTE_COMMAND_IDS.pinNote,
              label: labels.pinNote,
              icon: 'pin',
              keywords: keywords.pinNote
            }
      ]
    : [];

  const actions: PaletteCommand[] = [
    ...newNoteCommands,
    {
      id: PALETTE_COMMAND_IDS.newGroup,
      label: labels.newGroup,
      icon: 'folderPlus',
      keywords: keywords.newGroup
    },
    {
      id: PALETTE_COMMAND_IDS.toggleSidebar,
      label: state.isSidebarCollapsed ? labels.showSidebar : labels.hideSidebar,
      icon: 'sidebar',
      shortcut: shortcut(SHORTCUT_IDS.toggleSidebar),
      keywords: keywords.sidebar
    },
    ...splitCommand,
    ...paneCommands,
    ...mergeCommand,
    ...tabCommands,
    {
      id: PALETTE_COMMAND_IDS.reloadNotes,
      label: labels.reloadNotes,
      icon: 'refresh',
      shortcut: shortcut(SHORTCUT_IDS.reloadNotes),
      keywords: keywords.reloadNotes
    },
    ...findCommand,
    ...editorModeCommand,
    ...pageWidthCommand,
    {
      id: PALETTE_COMMAND_IDS.toggleLeaves,
      label: state.isLeavesOn ? labels.leavesOff : labels.leavesOn,
      icon: 'leaf',
      shortcut: shortcut(SHORTCUT_IDS.toggleLeaves),
      keywords: keywords.leaves
    },
    {
      id: PALETTE_COMMAND_IDS.zoomIn,
      label: labels.zoomIn,
      icon: 'plus',
      shortcut: shortcut(SHORTCUT_IDS.zoomIn),
      keywords: keywords.zoom
    },
    {
      id: PALETTE_COMMAND_IDS.zoomOut,
      label: labels.zoomOut,
      icon: 'minus',
      shortcut: shortcut(SHORTCUT_IDS.zoomOut),
      keywords: keywords.zoom
    },
    {
      id: PALETTE_COMMAND_IDS.resetZoom,
      label: labels.resetZoom,
      icon: 'refresh',
      hint:
        state.zoomPercent !== undefined && state.zoomPercent !== 100
          ? `${state.zoomPercent}%`
          : undefined,
      shortcut: shortcut(SHORTCUT_IDS.resetZoom),
      keywords: keywords.zoom
    },
    ...themeCommands,
    ...pinCommand,
    ...exportCommand,
    {
      id: PALETTE_COMMAND_IDS.checkForUpdates,
      label: labels.checkForUpdates,
      icon: 'download',
      keywords: keywords.updates
    }
  ];

  return { navigation, actions };
}

/** Note rows for the palette: group names resolved, timestamps formatted. */
export function toPaletteNotes(
  notes: ReadonlyArray<NoteSummaryDto>,
  groups: ReadonlyArray<{ id: string; name: string }>,
  formatUpdatedAt: (updatedAt: number) => string
): PaletteNote[] {
  const groupNames = new Map(groups.map(group => [group.id, group.name]));
  return notes.map(note => ({
    id: note.id,
    title: note.title,
    icon: note.icon,
    iconColor: note.iconColor,
    groupName: note.groupId ? (groupNames.get(note.groupId) ?? null) : null,
    updatedAt: note.updatedAt,
    updatedLabel: formatUpdatedAt(note.updatedAt)
  }));
}
