import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { useNoteList } from '@/features/notes/hooks/use-note-list';
import { useNoteCatalog } from '@/features/notes/hooks/use-note-catalog';
import {
  requestNotesReload,
  useNotesChanged
} from '@/features/notes/hooks/use-notes-changed';
import { useWikilinkNavigation } from '@/features/notes/hooks/use-wikilink-navigation';
import { useNoteOpenTimes } from '@/features/notes/hooks/use-note-open-times';
import { usePageWidth } from '@/features/notes/hooks/use-page-width';
import { pageWidthStore } from '@/features/notes/model/page-width';
import { pendingEdits } from '@/shared/editing/pending-edits';
import { GraphViewLoader } from '@/features/graph/ui/organisms/graph-view-loader';
import { GRAPH_SCOPES } from '@/features/graph/model/graph-scope';
import type { GraphScope } from '@/features/graph/model/graph-scope';
import { NoteSidebar } from '@/features/notes/ui/organisms/note-sidebar';
import { NoteWorkspace } from '@/features/notes/ui/organisms/note-workspace';
import type { NoteWorkspaceHandle } from '@/features/notes/ui/organisms/note-workspace';
import { buildNoteBreadcrumb } from '@/features/notes/model/note-breadcrumb';
import { useWorkspaceDatabases } from '@/features/databases';
import { HomeView } from '@/features/home/ui/organisms/home-view';
import { HomeHero } from '@/features/home/ui/molecules/home-hero';
import { homeMessages } from '@/features/home/messages';
import { formatToday } from '@/features/home/model/format-today';
import { TideTransition } from '@/features/home/ui/organisms/tide-transition';
import { useTideTransition } from '@/features/home/hooks/use-tide-transition';
import { FallingLeavesOverlay } from '@/features/ambient/ui/organisms/falling-leaves-overlay';
import type {
  NotePlacement,
  NoteSummaryDto
} from '@/features/notes/api/note.contracts';
import { McpSetupPanel } from '@/features/mcp/ui/organisms/mcp-setup-panel';
import { NoteStatsPanel } from '@/features/stats/ui/organisms/note-stats-panel';
import {
  DEFAULT_EDITOR_MODE,
  toggleEditorMode
} from '@/features/notes/model/editor-mode';
import type { EditorMode } from '@/features/notes/model/editor-mode';
import { noteMessages } from '@/features/notes/messages';
import { useGroupList } from '@/features/groups/hooks/use-group-list';
import { GroupNameDialog } from '@/features/groups/ui/organisms/group-name-dialog';
import { groupMessages } from '@/features/groups/messages';
import { useImageUpload } from '@/features/images/hooks/use-image-upload';
import { useImageClipboard } from '@/features/images/hooks/use-image-clipboard';
import { resolveEditorMode } from '@/features/notes/model/note-composition';
import { SettingsDialog } from '@/features/theme/ui/molecules/settings-dialog';
import type { SettingsSection } from '@/features/theme/ui/molecules/settings-dialog';
import type { ThemeControl } from '@/features/theme/hooks/use-theme';
import type { EditorModeSettingControl } from '@/features/theme/hooks/use-editor-mode-setting';
import { useCallMeetingCreated } from '@/features/call-detection';
import type {
  CallDetectionSettingControl,
  CallMeetingDto
} from '@/features/call-detection';
import { EDITOR_MODE_SETTINGS } from '@/features/theme/model/editor-mode-setting';
import { themeMessages } from '@/features/theme/messages';
import { useNotesExport } from '@/features/export/hooks/use-notes-export';
import { EXPORT_NOTICE_TONES } from '@/features/export/model/export-summary';
import { useAppUpdater } from '@/features/updates/hooks/use-app-updater';
import { AboutPanel } from '@/features/updates/ui/molecules/about-panel';
import { updateMessages } from '@/features/updates/messages';
import { openExternalUrl } from '@/shared/ipc/external-link-client';
import { Button } from '@/shared/ui/atoms/button';
import { ConfirmDialog } from '@/shared/ui/molecules/confirm-dialog';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { Icon } from '@/shared/ui/atoms/icon';
import { toAppError } from '@/shared/ipc/app-error';
import { ERROR_CODES } from '@/shared/ipc/contracts';
import { getSharedErrorMessage, sharedMessages } from '@/shared/i18n/messages';
import { resolveNewNoteGroupId } from '@/features/notes/model/note-sections';
import { formatNoteTimestamp } from '@/shared/i18n/format-timestamp';
import { CommandPaletteDialog } from '@/features/command-palette/ui/organisms/command-palette-dialog';
import { useTabLayout } from '@/features/tabs/hooks/use-tab-layout';
import {
  DEFAULT_SPLIT_RATIO,
  PANE_SIDES,
  activeNoteId,
  canSplit,
  focusedPaneSide,
  isSplitVisible,
  stripItems,
  visiblePanes
} from '@/features/tabs/model/tab-layout';
import type {
  Tab,
  TabLayoutAction,
  ViewPane
} from '@/features/tabs/model/tab-layout';
import {
  resolveTabTitle,
  withLiveTitle
} from '@/features/tabs/model/tab-title';
import type { LiveTitles } from '@/features/tabs/model/tab-title';
import {
  TabStrip,
  panelElementId,
  tabElementId
} from '@/features/tabs/ui/molecules/tab-strip';
import type {
  TabStripEntry,
  TabStripTab
} from '@/features/tabs/ui/molecules/tab-strip';
import { SplitDivider } from '@/features/tabs/ui/atoms/split-divider';
import { PaneDropHint } from '@/features/tabs/ui/molecules/pane-drop-hint';
import {
  DROP_PANE_ATTRIBUTE,
  useNoteDrop
} from '@/features/tabs/hooks/use-note-drop';
import type { PaneDropZone } from '@/features/tabs/model/pane-drop';
import { tabMessages } from '@/features/tabs/messages';
import { AppRail } from './ui/organisms/app-rail';
import { AppTitleBar } from './ui/organisms/app-title-bar';
import { ZoomIndicator } from './ui/molecules/zoom-indicator';
import { useAppShortcuts } from './use-app-shortcuts';
import { useAppZoom } from './use-app-zoom';
import type { VimModeSettingControl } from '@/features/theme/hooks/use-vim-mode-setting';
import type { TransparencyControl } from '@/features/theme/hooks/use-transparency-setting';
import {
  SHORTCUT_IDS,
  ariaKeyShortcuts,
  describeShortcuts,
  isMacPlatform,
  isWindowsPlatform,
  modifierLabel as formatModifier,
  shortcutKeyCaps,
  shortcutLabel,
  LAST_TAB_KEY,
  NUMBERED_TAB_COUNT
} from './app-shortcuts';
import type { ShortcutId } from './app-shortcuts';
import { tabLayoutActionOf } from './tab-shortcut-actions';
import { useFlushPendingEdits } from './use-flush-pending-edits';
import {
  PALETTE_COMMAND_IDS,
  PALETTE_THEME_COMMANDS,
  buildPaletteCommands,
  isPaletteCommandId,
  toPaletteNotes
} from './palette-commands';
import { useSidebarCollapse } from './use-sidebar-collapse';
import { useSidebarWidth } from './use-sidebar-width';
import { SidebarResizeHandle } from './ui/atoms/sidebar-resize-handle';
import { usePreventFileNavigation } from './use-prevent-file-navigation';
import { existingNoteIds } from './existing-note-ids';
import './app-shell.css';

type MainView = { kind: 'editor' } | { kind: 'graph'; scope: GraphScope };

/** Narrowest a split pane may get while dragging the divider. */
const MIN_PANE_WIDTH = 320;
/** How long the "Notes reloaded" notice stays up. */
const INFO_NOTICE_MS = 2400;

type GroupDialogState =
  | { mode: 'create' }
  | { mode: 'rename'; groupId: string; name: string };

export interface AppShellProps {
  vimModeSetting: VimModeSettingControl;
  theme: ThemeControl;
  editorModeSetting: EditorModeSettingControl;
  callDetectionSetting: CallDetectionSettingControl;
  transparencySetting: TransparencyControl;
}

function userFacingError(error: unknown): string {
  const appError = toAppError(error);
  return appError.code === ERROR_CODES.validationFailed
    ? appError.message
    : getSharedErrorMessage(appError.code);
}

export function AppShell({
  vimModeSetting,
  theme,
  editorModeSetting,
  callDetectionSetting,
  transparencySetting
}: AppShellProps) {
  const noteList = useNoteList();
  const groupList = useGroupList();
  const imageUpload = useImageUpload();
  const imageClipboard = useImageClipboard();
  const notesExport = useNotesExport();
  const appUpdater = useAppUpdater(() => openSettings('about'));
  const noteCatalog = useNoteCatalog();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const sidebar = useSidebarCollapse();
  const sidebarWidth = useSidebarWidth();
  const appZoom = useAppZoom();
  const panelId = useId();
  /** The sidebar filter input is revealed (⇧⌘F, or ⌘F with no note open). */
  usePreventFileNavigation();
  useFlushPendingEdits();

  const [vimFocusNoteId, setVimFocusNoteId] = useState<string | null>(null);
  const tabs = useTabLayout();
  const { layout } = tabs;
  /** Titles typed in the open note pages: tabs follow them before the save. */
  const [liveTitles, setLiveTitles] = useState<LiveTitles>(() => new Map());
  function setLiveTitle(noteId: string, title: string | null) {
    setLiveTitles(current => withLiveTitle(current, noteId, title));
  }
  const tabsId = useId();
  /** Note of the focused tab or pane: the sidebar highlights it, commands act on it. */
  const selectedNoteId = activeNoteId(layout);
  const selectedPageWidth = usePageWidth(selectedNoteId ?? '');
  /** Mounted note pages by note id (one pane per visible note): Cmd/Ctrl+F. */
  const workspaceHandlesRef = useRef(new Map<string, NoteWorkspaceHandle>());

  const { databases } = useWorkspaceDatabases(selectedNoteId);
  const databaseNames = useMemo(
    () => new Map(databases.map(database => [database.id, database.name])),
    [databases]
  );
  /** Notes on screen, left to right (empty: Home). */
  const panes = visiblePanes(layout);
  /** Last opened times for the sidebar's Recent section, from what is on screen. */
  const noteOpenTimes = useNoteOpenTimes({
    notes: noteList.notes,
    isFullList: noteList.isFullList,
    visibleNoteIds: panes.map(pane => pane.noteId)
  });
  const isSplitShown = isSplitVisible(layout);
  const isSplitPossible = canSplit(layout);
  const [splitOrientation, setSplitOrientation] = useState<
    'horizontal' | 'vertical'
  >('vertical');
  const [createdNoteId, setCreatedNoteId] = useState<string | null>(null);
  /** Last note created from the sidebar/shortcut: the sidebar reveals it. */
  const [revealNoteId, setRevealNoteId] = useState<string | null>(null);
  /** Raw/Live chosen per open note; a note opened anew starts in live preview. */
  const [requestedModes, setRequestedModes] = useState<
    Readonly<Record<string, EditorMode>>
  >({});
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const infoTimerRef = useRef<number | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsInitialSection, setSettingsInitialSection] =
    useState<SettingsSection>('general');

  function openSettings(section: SettingsSection = 'general') {
    setSettingsInitialSection(section);
    setIsSettingsOpen(true);
  }
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [groupDialog, setGroupDialog] = useState<GroupDialogState | null>(null);
  const [groupDialogError, setGroupDialogError] = useState<string | null>(null);
  const [isGroupSubmitting, setIsGroupSubmitting] = useState(false);
  const [noteIdPendingDelete, setNoteIdPendingDelete] = useState<string | null>(
    null
  );
  const [groupIdPendingDelete, setGroupIdPendingDelete] = useState<
    string | null
  >(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [mainView, setMainView] = useState<MainView>({ kind: 'editor' });
  /** Bumped whenever notes or groups may have changed (graph, home stats). */
  const [notesRevision, setNotesRevision] = useState(0);
  /** Falling ASCII leaves (Ctrl+L); not persisted across restarts. */
  const [isLeavesOn, setIsLeavesOn] = useState(false);
  const tide = useTideTransition();

  const isMac = isMacPlatform();
  const isWindows = isWindowsPlatform();
  const modifierLabel = formatModifier(isMac);
  const sidebarShortcut = shortcutLabel(SHORTCUT_IDS.toggleSidebar, isMac);
  const sidebarKeyShortcuts = ariaKeyShortcuts(
    SHORTCUT_IDS.toggleSidebar,
    isMac
  );
  const graphShortcut = shortcutLabel(SHORTCUT_IDS.toggleGraph, isMac);
  const isGraphOpen = mainView.kind === 'graph';
  const isHome = !isGraphOpen && selectedNoteId === null;
  const isLiveOnly =
    editorModeSetting.setting === EDITOR_MODE_SETTINGS.liveOnly;

  function modeOf(noteId: string | null): EditorMode {
    return resolveEditorMode({
      isLiveOnly,
      requestedMode:
        (noteId ? requestedModes[noteId] : undefined) ?? DEFAULT_EDITOR_MODE
    });
  }

  const selectedMode = modeOf(selectedNoteId);

  function setNoteMode(noteId: string, mode: EditorMode) {
    setRequestedModes(current => ({ ...current, [noteId]: mode }));
  }

  /** A note opened anew (not already in a tab or on screen) starts in live preview. */
  function resetNoteModeUnlessOpen(noteId: string) {
    if (
      layout.looseNoteId === noteId ||
      layout.tabs.some(tab => tab.noteId === noteId)
    ) {
      return;
    }
    setRequestedModes(current => {
      if (!(noteId in current)) {
        return current;
      }
      const next = { ...current };
      delete next[noteId];
      return next;
    });
  }

  function showInfo(message: string) {
    if (infoTimerRef.current !== null) {
      window.clearTimeout(infoTimerRef.current);
    }
    setInfoMessage(message);
    infoTimerRef.current = window.setTimeout(() => {
      infoTimerRef.current = null;
      setInfoMessage(null);
    }, INFO_NOTICE_MS);
  }

  useEffect(
    () => () => {
      if (infoTimerRef.current !== null) {
        window.clearTimeout(infoTimerRef.current);
      }
    },
    []
  );

  // Tabs restored from a previous session (or left open while another
  // process deleted notes) close once the full note list shows they are gone;
  // their saved page width goes with them.
  const { dispatch: dispatchTabs } = tabs;
  useEffect(() => {
    const noteIds = existingNoteIds({
      notes: noteList.notes,
      isFullList: noteList.isFullList
    });
    if (noteIds !== null) {
      dispatchTabs({ type: 'keepNotes', noteIds });
      pageWidthStore.prune(new Set(noteIds));
    }
  }, [noteList.notes, noteList.isFullList, dispatchTabs]);

  function bumpNotesRevision() {
    setNotesRevision(revision => revision + 1);
  }

  function refreshAll() {
    void noteList.refresh();
    if (noteList.isSearching) {
      void noteCatalog.reload();
    }
    void groupList.refresh().catch(() => undefined);
    bumpNotesRevision();
  }

  /**
   * Shows Home: clears the open note. Unmounting its workspace flushes the
   * pending edits (content and uncommitted title), exactly like switching
   * notes does (see `useNoteDocument`).
   */
  function goHome() {
    setMainView({ kind: 'editor' });
    setCreatedNoteId(null);
    tabs.dispatch({ type: 'showHome' });
  }

  /**
   * Re-fetches the note list, groups, titles, backlinks, the graph and every
   * open note (unsaved local edits are kept), then confirms it.
   */
  function reloadNotes() {
    requestNotesReload();
    if (noteList.isSearching) {
      void noteCatalog.reload();
    }
    showInfo(noteMessages.reloadedNotice);
  }

  /** Pairs the shown note with the last used tab, or closes the split. */
  function toggleSplit() {
    if (!isSplitPossible) {
      return;
    }
    setMainView({ kind: 'editor' });
    tabs.dispatch({ type: 'toggleSplit' });
  }

  function focusPane(tabId: string) {
    if (tabId !== layout.activeTabId) {
      tabs.dispatch({ type: 'activateTab', tabId });
    }
  }

  /** A note dragged from the sidebar or a tab was dropped on the main area. */
  function handleDropNote(noteId: string, zone: PaneDropZone) {
    if (zone.kind === 'open') {
      openNoteInNewTab(noteId);
      return;
    }
    setMainView({ kind: 'editor' });
    if (noteId !== selectedNoteId) {
      setCreatedNoteId(null);
    }
    resetNoteModeUnlessOpen(noteId);
    if (zone.kind === 'side') {
      tabs.dispatch({ type: 'dropNoteToSide', noteId, side: zone.side });
      return;
    }
    const tabId = panes[zone.index]?.tabId;
    if (tabId) {
      tabs.dispatch({ type: 'dropNoteOnPane', noteId, tabId });
    }
  }

  function handleQueryChange(query: string) {
    // Tab titles of notes outside the search results come from the catalog.
    if (query.trim() && !noteList.isSearching) {
      void noteCatalog.reload();
    }
    noteList.setQuery(query);
  }

  function openPalette() {
    setIsPaletteOpen(true);
    // The sidebar list holds search results while searching: fetch them all.
    if (noteList.isSearching) {
      void noteCatalog.reload();
    }
  }

  function togglePalette() {
    if (isPaletteOpen) {
      setIsPaletteOpen(false);
    } else {
      openPalette();
    }
  }

  function toggleSelectedEditorMode() {
    if (selectedNoteId && !isLiveOnly) {
      setNoteMode(selectedNoteId, toggleEditorMode(selectedMode));
    }
  }

  function openCreateGroupDialog() {
    setGroupDialogError(null);
    setGroupDialog({ mode: 'create' });
  }

  /**
   * Single click: focuses the tab that already shows the note, or shows it in
   * the preview tab (the only tab whose note a click replaces).
   */
  function openNote(noteId: string) {
    setMainView({ kind: 'editor' });
    handleSelectNote(noteId);
  }

  /**
   * Double click (or Cmd/Ctrl+click): the note gets a kept tab. The first
   * click of a double click already showed it in the preview tab, which is
   * kept as is, so its workspace never remounts.
   */
  function openNoteInNewTab(noteId: string) {
    setMainView({ kind: 'editor' });
    if (noteId !== selectedNoteId) {
      setCreatedNoteId(null);
    }
    resetNoteModeUnlessOpen(noteId);
    tabs.dispatch({ type: 'openNoteInNewTab', noteId });
  }

  async function handleCreateNoteTitled(title: string) {
    try {
      const note = await noteList.create({ title });
      resetNoteModeUnlessOpen(note.id);
      setCreatedNoteId(null);
      tabs.dispatch({ type: 'openNoteInNewTab', noteId: note.id });
      setMainView({ kind: 'editor' });
      bumpNotesRevision();
      if (noteList.isSearching) {
        noteList.setQuery('');
      }
    } catch (error: unknown) {
      setErrorMessage(userFacingError(error));
    }
  }

  const wikilinkNavigation = useWikilinkNavigation({
    onOpenNote: openNote,
    onCreateNote: title => void handleCreateNoteTitled(title),
    onError: error => setErrorMessage(userFacingError(error))
  });

  function toggleGraph(scope: GraphScope = GRAPH_SCOPES.global) {
    setMainView(current =>
      current.kind === 'graph' ? { kind: 'editor' } : { kind: 'graph', scope }
    );
  }

  /**
   * "Record" on the call prompt created a note holding one meeting block (and
   * started recording it when it could): open it, without taking focus from
   * the call.
   */
  function handleCallMeetingCreated(callMeeting: CallMeetingDto) {
    resetNoteModeUnlessOpen(callMeeting.noteId);
    setCreatedNoteId(null);
    tabs.dispatch({ type: 'openNoteInNewTab', noteId: callMeeting.noteId });
    setMainView({ kind: 'editor' });
    bumpNotesRevision();
    void noteList.refresh();
    if (noteList.isSearching) {
      noteList.setQuery('');
    }
    if (callMeeting.errorMessage !== null) {
      setErrorMessage(callMeeting.errorMessage);
    }
  }

  useCallMeetingCreated(handleCallMeetingCreated);

  useNotesChanged(refreshAll);

  const noteDrop = useNoteDrop({
    isSplit: isSplitShown,
    isStacked: splitOrientation === 'horizontal',
    isEnabled: !isGraphOpen,
    onDropNote: handleDropNote
  });

  /**
   * Runs a page tree change that also rewrites a parent's page markers
   * (contract §13): open notes are saved first so the change never races
   * their edits, then they reload the rewritten parents.
   */
  async function changePageTree<T>(change: () => Promise<T>): Promise<T> {
    await pendingEdits.flushAll();
    try {
      return await change();
    } finally {
      requestNotesReload();
    }
  }

  /** Creates a page under `parentId` and opens it with its title focused. */
  async function handleCreateSubpage(parentId: string) {
    try {
      const note = await changePageTree(() => noteList.create({ parentId }));
      openCreatedNote(note);
    } catch (error: unknown) {
      setErrorMessage(userFacingError(error));
    }
  }

  /**
   * Pages whose block was removed from their parent page, after the user
   * confirmed (the parent is already saved without the blocks).
   */
  async function handleDeletePages(noteIds: ReadonlyArray<string>) {
    tabs.dispatch({ type: 'removeNotes', noteIds: [...noteIds] });
    try {
      for (const noteId of noteIds) {
        await noteList.remove(noteId);
      }
    } finally {
      bumpNotesRevision();
      requestNotesReload();
    }
  }

  /** Opens a just-created note in a kept tab, with its title focused. */
  function openCreatedNote(note: Pick<NoteSummaryDto, 'id'>) {
    resetNoteModeUnlessOpen(note.id);
    setCreatedNoteId(note.id);
    setRevealNoteId(note.id);
    tabs.dispatch({ type: 'openNoteInNewTab', noteId: note.id });
    setMainView({ kind: 'editor' });
    bumpNotesRevision();
    if (noteList.isSearching) {
      noteList.setQuery('');
    }
  }

  // The tide reveals the note later than the click: use the latest state.
  const openCreatedNoteRef = useRef(openCreatedNote);
  useEffect(() => {
    openCreatedNoteRef.current = openCreatedNote;
  });

  async function handleCreateNote(groupId: string | null) {
    try {
      const note = await noteList.create(groupId ? { groupId } : {});
      openCreatedNote(note);
    } catch (error: unknown) {
      setErrorMessage(userFacingError(error));
    }
  }

  /**
   * Home's central "New note": the note is created while the tide rises and
   * swaps in once the area is covered (the tide never adds waiting).
   */
  async function handleHomeNewNote() {
    if (tide.run !== null) {
      return;
    }
    const groupId = resolveNewNoteGroupId(
      selectedNoteId,
      noteList.notes,
      groupList.groups
    );
    const runId = tide.start();
    try {
      const note = await noteList.create(groupId ? { groupId } : {});
      tide.settle(runId, () => openCreatedNoteRef.current(note));
    } catch (error: unknown) {
      const message = userFacingError(error);
      tide.settle(runId, () => setErrorMessage(message));
    }
  }

  /** "New note" without a target: lands in the open note's group. */
  function handleNewNote() {
    void handleCreateNote(
      resolveNewNoteGroupId(selectedNoteId, noteList.notes, groupList.groups)
    );
  }

  async function handleReorderNote(
    noteId: string,
    anchorNoteId: string,
    placement: NotePlacement
  ) {
    try {
      await noteList.reorder(noteId, anchorNoteId, placement);
    } catch (error: unknown) {
      setErrorMessage(userFacingError(error));
      refreshAll();
    }
  }

  async function handleMoveNote(noteId: string, groupId: string | null) {
    try {
      await noteList.moveToGroup(noteId, groupId);
    } catch (error: unknown) {
      setErrorMessage(userFacingError(error));
      refreshAll();
    }
  }

  /**
   * Pins or unpins a note (stored with the note; its version and update time
   * stay). The list refresh shows it; while searching, the palette's catalog
   * is refreshed too, since it decides between Pin and Unpin.
   */
  async function handleSetNotePinned(noteId: string, isPinned: boolean) {
    try {
      await (isPinned ? noteList.pin(noteId) : noteList.unpin(noteId));
      if (noteList.isSearching) {
        void noteCatalog.reload();
      }
    } catch (error: unknown) {
      setErrorMessage(userFacingError(error));
      refreshAll();
    }
  }

  async function handleMoveNoteToTopLevel(
    noteId: string,
    expectedVersion: number
  ) {
    try {
      await changePageTree(() =>
        noteList.moveToTopLevel(noteId, expectedVersion)
      );
    } catch (error: unknown) {
      setErrorMessage(userFacingError(error));
      refreshAll();
    }
  }

  async function handleConfirmDeleteNote() {
    const noteId = noteIdPendingDelete;
    setNoteIdPendingDelete(null);
    if (!noteId) {
      return;
    }
    // Its tab (or pane) closes; a split pair falls back to a single tab.
    tabs.dispatch({ type: 'removeNotes', noteIds: [noteId] });
    try {
      await changePageTree(() => noteList.remove(noteId));
      bumpNotesRevision();
    } catch (error: unknown) {
      setErrorMessage(userFacingError(error));
      refreshAll();
    }
  }

  async function handleSubmitGroup(name: string) {
    if (!groupDialog) {
      return;
    }
    setIsGroupSubmitting(true);
    setGroupDialogError(null);
    try {
      if (groupDialog.mode === 'create') {
        await groupList.create(name);
      } else {
        await groupList.rename(groupDialog.groupId, name);
      }
      setGroupDialog(null);
      bumpNotesRevision();
    } catch (error: unknown) {
      setGroupDialogError(userFacingError(error));
    } finally {
      setIsGroupSubmitting(false);
    }
  }

  async function handleConfirmDeleteGroup() {
    const groupId = groupIdPendingDelete;
    setGroupIdPendingDelete(null);
    if (!groupId) {
      return;
    }
    try {
      await groupList.remove(groupId);
      await noteList.refresh();
      bumpNotesRevision();
    } catch (error: unknown) {
      setErrorMessage(userFacingError(error));
      refreshAll();
    }
  }

  function handleSelectNote(noteId: string) {
    if (noteId === selectedNoteId) {
      return;
    }
    setCreatedNoteId(null);
    resetNoteModeUnlessOpen(noteId);
    tabs.dispatch({ type: 'openNote', noteId });
  }

  /** The note was deleted elsewhere (MCP): close its tab or pane. */
  function handleNoteMissing(noteId: string) {
    tabs.dispatch({ type: 'removeNotes', noteIds: [noteId] });
    void noteList.refresh();
  }

  function focusNotesSearch() {
    sidebar.setCollapsed(false);
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    });
  }

  /**
   * Find in the focused pane's note (its editor). Without an editor to search
   * (Home, the graph over the panes, a note still loading or showing a
   * meeting tab) it falls back to the notes search.
   */
  function openFindInNote() {
    const workspace =
      selectedNoteId !== null && !isGraphOpen
        ? workspaceHandlesRef.current.get(selectedNoteId)
        : undefined;
    if (!workspace?.openFind()) {
      focusNotesSearch();
    }
  }

  /** Cmd/Ctrl+W: over the graph it closes the graph rather than a hidden tab. */
  function closeActiveTab() {
    // With no active tab it does nothing (it never closes the window).
    if (isGraphOpen) {
      setMainView({ kind: 'editor' });
    } else if (layout.activeTabId !== null) {
      tabs.dispatch({ type: 'closeActiveTab' });
    }
  }

  /**
   * Runs a tab or split action from the keyboard or the palette. Moving focus
   * to a pane also moves keyboard focus into that pane's editor.
   */
  function runTabAction(action: TabLayoutAction) {
    setMainView({ kind: 'editor' });
    tabs.dispatch(action);
    if (action.type !== 'focusPaneSide' || !isSplitShown) {
      return;
    }
    const target = panes[action.side === PANE_SIDES.start ? 0 : 1];
    if (target) {
      // After the palette (if any) closed and handed focus back.
      requestAnimationFrame(() =>
        workspaceHandlesRef.current.get(target.noteId)?.focusEditor()
      );
    }
  }

  function tabShortcutHandler(id: ShortcutId) {
    return (key: string) => {
      const action = tabLayoutActionOf(id, key);
      if (action) {
        runTabAction(action);
      }
    };
  }

  function handleVimNavigation(action: string) {
    const buttons = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        '.app-shell__sidebar .note-item__main'
      )
    ).filter(button => button.getClientRects().length > 0);
    const current = buttons.indexOf(
      document.activeElement as HTMLButtonElement
    );
    if (action === 'note-next' || action === 'note-previous') {
      const next = action === 'note-next' ? current + 1 : current - 1;
      buttons[Math.max(0, Math.min(buttons.length - 1, next))]?.focus();
    } else if (action === 'note-open') {
      const button = buttons[current];
      const noteId =
        button?.closest<HTMLElement>('[data-note-id]')?.dataset.noteId;
      if (noteId) setVimFocusNoteId(noteId);
      button?.click();
    } else if (action === 'focus-left') {
      if (isSplitShown && selectedNoteId === panes[1]?.noteId) {
        runTabAction({ type: 'focusPaneSide', side: PANE_SIDES.start });
      } else {
        if (sidebar.isCollapsed) sidebar.toggle();
        requestAnimationFrame(() =>
          document
            .querySelector<HTMLButtonElement>(
              '.app-shell__sidebar .note-item__main[aria-current="page"], .app-shell__sidebar .note-item__main'
            )
            ?.focus()
        );
      }
    } else if (action === 'focus-right') {
      if (isSplitShown)
        runTabAction({ type: 'focusPaneSide', side: PANE_SIDES.end });
      else if (selectedNoteId)
        workspaceHandlesRef.current.get(selectedNoteId)?.focusEditor();
    } else if (action === 'split-vertical' && !isSplitShown) {
      runTabAction({ type: 'toggleSplit' });
    }
  }

  useAppShortcuts(
    {
      [SHORTCUT_IDS.newNote]: handleNewNote,
      [SHORTCUT_IDS.toggleEditorMode]: toggleSelectedEditorMode,
      [SHORTCUT_IDS.findInNote]: openFindInNote,
      [SHORTCUT_IDS.focusSearch]: focusNotesSearch,
      [SHORTCUT_IDS.toggleSidebar]: sidebar.toggle,
      [SHORTCUT_IDS.openSettings]: () => openSettings('general'),
      [SHORTCUT_IDS.toggleGraph]: () => toggleGraph(),
      [SHORTCUT_IDS.goHome]: goHome,
      [SHORTCUT_IDS.commandPalette]: togglePalette,
      [SHORTCUT_IDS.reloadNotes]: reloadNotes,
      [SHORTCUT_IDS.closeTab]: closeActiveTab,
      [SHORTCUT_IDS.toggleLeaves]: () => setIsLeavesOn(isOn => !isOn),
      [SHORTCUT_IDS.switchTab]: tabShortcutHandler(SHORTCUT_IDS.switchTab),
      [SHORTCUT_IDS.nextTab]: tabShortcutHandler(SHORTCUT_IDS.nextTab),
      [SHORTCUT_IDS.previousTab]: tabShortcutHandler(SHORTCUT_IDS.previousTab),
      [SHORTCUT_IDS.reopenClosedTab]: tabShortcutHandler(
        SHORTCUT_IDS.reopenClosedTab
      ),
      [SHORTCUT_IDS.focusLeftPane]: tabShortcutHandler(
        SHORTCUT_IDS.focusLeftPane
      ),
      [SHORTCUT_IDS.focusRightPane]: tabShortcutHandler(
        SHORTCUT_IDS.focusRightPane
      ),
      [SHORTCUT_IDS.moveTabLeft]: tabShortcutHandler(SHORTCUT_IDS.moveTabLeft),
      [SHORTCUT_IDS.moveTabRight]: tabShortcutHandler(
        SHORTCUT_IDS.moveTabRight
      ),
      [SHORTCUT_IDS.zoomIn]: appZoom.zoomIn,
      [SHORTCUT_IDS.zoomOut]: appZoom.zoomOut,
      [SHORTCUT_IDS.resetZoom]: appZoom.resetZoom
    },
    {
      enabled: vimModeSetting.setting && !isSettingsOpen && !isPaletteOpen,
      onAction: handleVimNavigation
    }
  );

  function handleRunPaletteCommand(commandId: string) {
    if (!isPaletteCommandId(commandId)) {
      return;
    }
    switch (commandId) {
      case PALETTE_COMMAND_IDS.home:
        goHome();
        break;
      case PALETTE_COMMAND_IDS.graph:
        toggleGraph();
        break;
      case PALETTE_COMMAND_IDS.settings:
        openSettings('general');
        break;
      case PALETTE_COMMAND_IDS.newNote:
        void handleCreateNote(null);
        break;
      case PALETTE_COMMAND_IDS.newNoteInGroup:
        handleNewNote();
        break;
      case PALETTE_COMMAND_IDS.newGroup:
        openCreateGroupDialog();
        break;
      case PALETTE_COMMAND_IDS.toggleSidebar:
        sidebar.toggle();
        break;
      case PALETTE_COMMAND_IDS.toggleEditorMode:
        toggleSelectedEditorMode();
        break;
      case PALETTE_COMMAND_IDS.findInNote:
        // After the palette dialog closed and handed focus back.
        requestAnimationFrame(openFindInNote);
        break;
      case PALETTE_COMMAND_IDS.toggleFullWidth:
        if (selectedNoteId) {
          pageWidthStore.toggle(selectedNoteId);
        }
        break;
      case PALETTE_COMMAND_IDS.themeLight:
      case PALETTE_COMMAND_IDS.themeDark:
      case PALETTE_COMMAND_IDS.themeSystem:
        theme.changeMode(PALETTE_THEME_COMMANDS[commandId]);
        break;
      case PALETTE_COMMAND_IDS.exportNote:
        if (selectedNoteId) {
          notesExport.exportNote(selectedNoteId);
        }
        break;
      case PALETTE_COMMAND_IDS.pinNote:
      case PALETTE_COMMAND_IDS.unpinNote:
        if (selectedNoteId) {
          void handleSetNotePinned(
            selectedNoteId,
            commandId === PALETTE_COMMAND_IDS.pinNote
          );
        }
        break;
      case PALETTE_COMMAND_IDS.exportNotePdf:
        if (selectedNoteId) {
          notesExport.exportNotePdf(selectedNoteId);
        }
        break;
      case PALETTE_COMMAND_IDS.reloadNotes:
        reloadNotes();
        break;
      case PALETTE_COMMAND_IDS.toggleSplit:
        toggleSplit();
        break;
      case PALETTE_COMMAND_IDS.toggleLeaves:
        setIsLeavesOn(isOn => !isOn);
        break;
      case PALETTE_COMMAND_IDS.closeTab:
        closeActiveTab();
        break;
      case PALETTE_COMMAND_IDS.mergePanes:
        runTabAction({ type: 'mergeSplits' });
        break;
      case PALETTE_COMMAND_IDS.nextTab:
      case PALETTE_COMMAND_IDS.previousTab:
      case PALETTE_COMMAND_IDS.reopenClosedTab:
      case PALETTE_COMMAND_IDS.focusLeftPane:
      case PALETTE_COMMAND_IDS.focusRightPane:
      case PALETTE_COMMAND_IDS.moveTabLeft:
      case PALETTE_COMMAND_IDS.moveTabRight: {
        // These palette ids match their shortcut ids (none reads the key).
        const action = tabLayoutActionOf(SHORTCUT_IDS[commandId], '');
        if (action) {
          runTabAction(action);
        }
        break;
      }
      case PALETTE_COMMAND_IDS.zoomIn:
        appZoom.zoomIn();
        break;
      case PALETTE_COMMAND_IDS.zoomOut:
        appZoom.zoomOut();
        break;
      case PALETTE_COMMAND_IDS.resetZoom:
        appZoom.resetZoom();
        break;
      case PALETTE_COMMAND_IDS.checkForUpdates:
        openSettings('about');
        void appUpdater.checkNow();
        break;
    }
  }

  const newNoteGroupId = resolveNewNoteGroupId(
    selectedNoteId,
    noteList.notes,
    groupList.groups
  );
  const paletteNow = Date.now();
  const paletteSource = {
    ...buildPaletteCommands({
      isMac,
      isHome,
      isGraphOpen,
      isSidebarCollapsed: sidebar.isCollapsed,
      hasOpenNote: selectedNoteId !== null,
      isOpenNotePinned:
        ((noteList.isSearching ? noteCatalog.notes : noteList.notes).find(
          note => note.id === selectedNoteId
        )?.pinnedAt ?? null) !== null,
      isOpenNoteFullWidth:
        selectedNoteId !== null && selectedPageWidth.isFullWidth,
      canToggleEditorMode: selectedNoteId !== null && !isLiveOnly,
      editorMode: selectedMode,
      themeMode: theme.mode,
      newNoteGroupName:
        groupList.groups.find(group => group.id === newNoteGroupId)?.name ??
        null,
      isSplitView: isSplitShown,
      canToggleSplit: isSplitPossible,
      isLeavesOn,
      tabCount: layout.tabs.length,
      hasActiveTab: layout.activeTabId !== null,
      canReopenClosedTab: layout.closedNoteIds.length > 0,
      focusedPaneSide: focusedPaneSide(layout),
      hasSplits: layout.split !== null || layout.otherSplits.length > 0,
      zoomPercent: appZoom.percent
    }),
    notes: toPaletteNotes(
      noteList.isSearching ? noteCatalog.notes : noteList.notes,
      groupList.groups,
      updatedAt => formatNoteTimestamp(updatedAt, paletteNow)
    )
  };

  const noteTitlePendingDelete =
    noteList.notes.find(note => note.id === noteIdPendingDelete)?.title ??
    noteMessages.untitled;
  const groupNamePendingDelete =
    groupList.groups.find(group => group.id === groupIdPendingDelete)?.name ??
    '';

  // Tab titles & icons: the title typed in an open page wins (it is saved only on
  // commit); then the sidebar list, and while it holds search results, the
  // catalog covers notes outside them.
  const titlesById = new Map<string, string>();
  const iconsById = new Map<
    string,
    { icon: string | null; iconColor: string | null }
  >();
  for (const note of noteCatalog.notes) {
    titlesById.set(note.id, note.title);
    iconsById.set(note.id, { icon: note.icon, iconColor: note.iconColor });
  }
  for (const note of noteList.notes) {
    titlesById.set(note.id, note.title);
    iconsById.set(note.id, { icon: note.icon, iconColor: note.iconColor });
  }
  function tabTitle(tab: Tab): string {
    return resolveTabTitle(
      tab.noteId,
      liveTitles,
      titlesById,
      noteMessages.untitled
    );
  }
  function toStripTab(tab: Tab): TabStripTab {
    const iconData = iconsById.get(tab.noteId);
    return {
      tabId: tab.id,
      noteId: tab.noteId,
      title: tabTitle(tab),
      icon: iconData?.icon ?? null,
      iconColor: iconData?.iconColor ?? null,
      isActive: tab.id === layout.activeTabId,
      isShown: panes.some(pane => pane.tabId === tab.id),
      isPreview: tab.id === layout.previewTabId
    };
  }
  function tabShortcut(tab: Tab): string | null {
    const index = layout.tabs.findIndex(candidate => candidate.id === tab.id);
    if (index >= 0 && index < NUMBERED_TAB_COUNT) {
      return `${modifierLabel}${index + 1}`;
    }
    // Past the numbered tabs, the last tab answers to Cmd/Ctrl+9.
    return index >= 0 && index === layout.tabs.length - 1
      ? `${modifierLabel}${LAST_TAB_KEY}`
      : null;
  }
  const stripEntries: TabStripEntry[] = stripItems(layout).map(item => {
    return item.kind === 'tab'
      ? {
          kind: 'tab',
          tab: toStripTab(item.tab),
          shortcutHint: tabShortcut(item.tab),
          closeLabel: tabMessages.closeTab(tabTitle(item.tab))
        }
      : {
          kind: 'pair',
          primary: toStripTab(item.primary),
          secondary: toStripTab(item.secondary),
          primaryShortcutHint: tabShortcut(item.primary),
          secondaryShortcutHint: tabShortcut(item.secondary),
          label: tabMessages.pairLabel(
            tabTitle(item.primary),
            tabTitle(item.secondary)
          ),
          primaryCloseLabel: tabMessages.closeTab(tabTitle(item.primary)),
          secondaryCloseLabel: tabMessages.closeTab(tabTitle(item.secondary))
        };
  });
  const splitRatio = layout.split?.ratio ?? DEFAULT_SPLIT_RATIO;
  const noteTitles = (
    noteList.isSearching ? noteCatalog.notes : noteList.notes
  ).map(note => note.title);

  function renderHome(): ReactNode {
    return (
      // Not a drop pane: a note dropped on Home opens in a tab.
      <section key="home" className="app-shell__pane">
        <HomeView>
          <HomeHero
            eyebrow={formatToday(new Date())}
            title={homeMessages.title}
            description={homeMessages.description}
            actionLabel={noteMessages.sidebar.newNote}
            shortcutPrefix={homeMessages.shortcutPrefix}
            shortcutKeys={shortcutKeyCaps(SHORTCUT_IDS.newNote, isMac)}
            onAction={() => void handleHomeNewNote()}
          />
        </HomeView>
        {noteDrop.zone?.kind === 'open'
          ? renderDropHint('app-shell__drop', tabMessages.drop.open)
          : null}
      </section>
    );
  }

  function renderDropHint(className: string, label: string): ReactNode {
    return (
      <div className={className}>
        <PaneDropHint label={label} icon="splitView" />
      </div>
    );
  }

  /** The drop highlight inside the pane at `index`, if a note is dragged over it. */
  function renderPaneDropHint(index: number): ReactNode {
    const zone = noteDrop.zone;
    if (zone === null) {
      return null;
    }
    if (zone.kind === 'side') {
      return renderDropHint(
        zone.side === PANE_SIDES.start
          ? 'app-shell__drop app-shell__drop--start'
          : 'app-shell__drop app-shell__drop--end',
        tabMessages.drop.toSide
      );
    }
    return zone.kind === 'pane' && zone.index === index
      ? renderDropHint('app-shell__drop', tabMessages.drop.onPane)
      : null;
  }

  function renderNoteWorkspace(noteId: string): ReactNode {
    return (
      <NoteWorkspace
        key={noteId}
        noteId={noteId}
        shouldFocusEditor={vimFocusNoteId === noteId}
        onEditorFocused={() => setVimFocusNoteId(null)}
        handleRef={handle => {
          const handles = workspaceHandlesRef.current;
          if (!handle) {
            return undefined;
          }
          handles.set(noteId, handle);
          return () => {
            if (handles.get(noteId) === handle) {
              handles.delete(noteId);
            }
          };
        }}
        breadcrumb={buildNoteBreadcrumb(
          noteId,
          noteList.isSearching ? noteCatalog.notes : noteList.notes,
          databaseNames
        )}
        mode={modeOf(noteId)}
        modifierLabel={modifierLabel}
        isModeToggleHidden={isLiveOnly}
        isFreshNote={createdNoteId === noteId}
        isExporting={notesExport.isExporting}
        onExport={() => notesExport.exportNote(noteId)}
        onExportPdf={() => notesExport.exportNotePdf(noteId)}
        onModeChange={mode => setNoteMode(noteId, mode)}
        onSaved={() => {
          requestNotesReload();
        }}
        onTitleDraftChange={title => setLiveTitle(noteId, title)}
        onOpenWikilink={target => void wikilinkNavigation.openWikilink(target)}
        onOpenNote={openNote}
        onOpenLocalGraph={() =>
          setMainView({ kind: 'graph', scope: GRAPH_SCOPES.local })
        }
        onMissing={() => handleNoteMissing(noteId)}
        notes={noteList.isSearching ? noteCatalog.notes : noteList.notes}
        onCreatePage={request => noteList.create(request)}
        onOpenCreatedPage={pageId => openCreatedNote({ id: pageId })}
        onDeletePages={handleDeletePages}
        onUploadImages={files => imageUpload.uploadImages(files, noteId)}
        onCopyImage={imageClipboard.copyImage}
      />
    );
  }

  /**
   * One pane per visible note, keyed by note id: focusing a pane, toggling
   * the sidebar, (un)splitting or keeping the preview tab never remounts a
   * pane that stays visible. A tabbed pane is a `tabpanel`; the
   * loose note (no tab) is a plain region.
   */
  function renderPanes(): ReactNode[] {
    if (panes.length === 0) {
      return [renderHome()];
    }
    const panelIds = panes.flatMap(pane =>
      pane.tabId === null ? [] : [panelElementId(tabsId, pane.tabId)]
    );
    return panes.flatMap((viewPane: ViewPane, index) => {
      const { tabId, noteId } = viewPane;
      const classes = ['app-shell__pane'];
      if (isSplitShown && tabId === layout.activeTabId) {
        classes.push('app-shell__pane--focused');
      }
      const style: CSSProperties | undefined = isSplitShown
        ? { flexGrow: index === 0 ? splitRatio : 1 - splitRatio }
        : undefined;
      const tabPanel =
        tabId === null
          ? {}
          : {
              id: panelElementId(tabsId, tabId),
              role: 'tabpanel',
              'aria-labelledby': tabElementId(tabsId, tabId)
            };
      const pane = (
        <section
          key={noteId}
          {...tabPanel}
          {...{ [DROP_PANE_ATTRIBUTE]: '' }}
          className={classes.join(' ')}
          style={style}
          onPointerDownCapture={
            tabId === null ? undefined : () => focusPane(tabId)
          }
          onFocusCapture={tabId === null ? undefined : () => focusPane(tabId)}
        >
          {renderNoteWorkspace(noteId)}
          {renderPaneDropHint(index)}
        </section>
      );
      return index === 1
        ? [
            <SplitDivider
              key="divider"
              label={tabMessages.divider}
              ratio={splitRatio}
              minPaneWidth={
                splitOrientation === 'horizontal' ? 180 : MIN_PANE_WIDTH
              }
              orientation={splitOrientation}
              controls={panelIds.join(' ')}
              onRatioChange={ratio =>
                tabs.dispatch({ type: 'setSplitRatio', ratio })
              }
              onReset={() =>
                tabs.dispatch({
                  type: 'setSplitRatio',
                  ratio: DEFAULT_SPLIT_RATIO
                })
              }
            />,
            pane
          ]
        : [pane];
    });
  }

  const shellClasses = ['app-shell'];
  if (sidebar.isCollapsed) {
    shellClasses.push('app-shell--sidebar-collapsed');
  }
  if (sidebarWidth.isResizing) {
    shellClasses.push('app-shell--sidebar-resizing');
  }

  return (
    <div
      className={shellClasses.join(' ')}
      style={{ '--sidebar-width': `${sidebarWidth.width}px` } as CSSProperties}
    >
      <AppTitleBar
        isOverlay={isMac}
        panelToggle={{
          panelId,
          isPanelCollapsed: sidebar.isCollapsed,
          label: sidebar.isCollapsed
            ? sharedMessages.chrome.showSidebar(sidebarShortcut)
            : sharedMessages.chrome.hideSidebar(sidebarShortcut),
          keyShortcuts: sidebarKeyShortcuts,
          onToggle: sidebar.toggle
        }}
        tabStrip={
          stripEntries.length > 0 ? (
            <TabStrip
              label={tabMessages.stripLabel}
              entries={stripEntries}
              idPrefix={tabsId}
              closeSplitLabel={tabMessages.closeSplit}
              reorderHint={tabMessages.reorderHint}
              previewHint={tabMessages.previewHint}
              isDragRegion={isMac || /Linux/.test(navigator.userAgent)}
              onActivate={tabId => {
                setMainView({ kind: 'editor' });
                tabs.dispatch({ type: 'activateTab', tabId });
              }}
              onClose={tabId => tabs.dispatch({ type: 'closeTab', tabId })}
              onKeep={tabId => tabs.dispatch({ type: 'keepTab', tabId })}
              onUnsplit={tabId => tabs.dispatch({ type: 'unsplit', tabId })}
              onPair={(sourceTabId, targetTabId) => {
                setMainView({ kind: 'editor' });
                tabs.dispatch({ type: 'pairTabs', sourceTabId, targetTabId });
              }}
              onReorder={(sourceTabId, targetTabId, position) =>
                tabs.dispatch({
                  type: 'reorderTabs',
                  sourceTabId,
                  targetTabId,
                  position
                })
              }
            />
          ) : null
        }
        zoomBadge={
          appZoom.isDefault
            ? null
            : {
                percent: appZoom.percent,
                label: sharedMessages.chrome.zoom.resetZoomWithLevel(
                  appZoom.percent,
                  shortcutLabel(SHORTCUT_IDS.resetZoom, isMac)
                ),
                keyShortcuts: ariaKeyShortcuts(SHORTCUT_IDS.resetZoom, isMac),
                onReset: appZoom.resetZoom
              }
        }
        splitToggle={
          stripEntries.length > 0
            ? {
                isActive: isSplitShown,
                isEnabled: isSplitPossible,
                label: isSplitShown
                  ? tabMessages.closeSplit
                  : isSplitPossible
                    ? tabMessages.splitView
                    : tabMessages.splitUnavailable,
                orientation: splitOrientation,
                onOrientationChange: (
                  orientation: 'horizontal' | 'vertical'
                ) => {
                  if (isSplitShown && orientation === splitOrientation) {
                    toggleSplit();
                  } else {
                    setSplitOrientation(orientation);
                    if (!isSplitShown) toggleSplit();
                  }
                },
                onToggle: toggleSplit
              }
            : null
        }
      />

      <AppRail
        isHome={isHome}
        isGraphOpen={isGraphOpen}
        themeMode={theme.mode}
        home={{
          label: sharedMessages.chrome.goHome(
            shortcutLabel(SHORTCUT_IDS.goHome, isMac)
          ),
          keyShortcuts: ariaKeyShortcuts(SHORTCUT_IDS.goHome, isMac)
        }}
        graph={{
          label: sharedMessages.chrome.openGraph(graphShortcut),
          keyShortcuts: ariaKeyShortcuts(SHORTCUT_IDS.toggleGraph, isMac)
        }}
        settings={{
          label: themeMessages.settings.open(
            shortcutLabel(SHORTCUT_IDS.openSettings, isMac)
          ),
          keyShortcuts: ariaKeyShortcuts(SHORTCUT_IDS.openSettings, isMac)
        }}
        onGoHome={goHome}
        onToggleGraph={() => toggleGraph()}
        onThemeChange={theme.changeMode}
        onOpenSettings={() => openSettings('general')}
      />

      <aside
        id={panelId}
        className="app-shell__sidebar"
        inert={sidebar.isCollapsed}
        aria-hidden={sidebar.isCollapsed}
      >
        <NoteSidebar
          notes={noteList.notes}
          locationNotes={
            noteList.isSearching && noteCatalog.notes.length > 0
              ? noteCatalog.notes
              : noteList.notes
          }
          groups={groupList.groups}
          query={noteList.query}
          isSearching={noteList.isSearching}
          status={noteList.status}
          selectedNoteId={selectedNoteId}
          noteOpenTimes={noteOpenTimes}
          searchInputRef={searchInputRef}
          searchShortcut={shortcutLabel(SHORTCUT_IDS.focusSearch, isMac)}
          searchKeyShortcuts={ariaKeyShortcuts(SHORTCUT_IDS.focusSearch, isMac)}
          newNoteLabel={noteMessages.sidebar.newNoteWithShortcut(
            shortcutLabel(SHORTCUT_IDS.newNote, isMac)
          )}
          newNoteKeyShortcuts={ariaKeyShortcuts(SHORTCUT_IDS.newNote, isMac)}
          revealNoteId={revealNoteId}
          onQueryChange={handleQueryChange}
          onRetry={refreshAll}
          onSelectNote={openNote}
          onOpenNoteInNewTab={openNoteInNewTab}
          onCreateSubpage={handleCreateSubpage}
          onNewNote={handleNewNote}
          onCreateNote={groupId => void handleCreateNote(groupId)}
          onCreateGroup={openCreateGroupDialog}
          onRenameGroup={groupId => {
            const group = groupList.groups.find(item => item.id === groupId);
            if (group) {
              setGroupDialogError(null);
              setGroupDialog({ mode: 'rename', groupId, name: group.name });
            }
          }}
          onDeleteGroup={setGroupIdPendingDelete}
          onDeleteNote={setNoteIdPendingDelete}
          onPinNote={noteId => void handleSetNotePinned(noteId, true)}
          onUnpinNote={noteId => void handleSetNotePinned(noteId, false)}
          onExportNote={notesExport.exportNote}
          onExportNotePdf={notesExport.exportNotePdf}
          onExportGroup={notesExport.exportGroup}
          onExportGroupPdf={notesExport.exportGroupPdf}
          onMoveNote={(noteId, groupId) => void handleMoveNote(noteId, groupId)}
          onReorderNote={(noteId, anchorNoteId, placement) =>
            void handleReorderNote(noteId, anchorNoteId, placement)
          }
          onMoveNoteToTopLevel={(noteId, expectedVersion) =>
            void handleMoveNoteToTopLevel(noteId, expectedVersion)
          }
        />
        <div className="app-shell__sidebar-resize">
          <SidebarResizeHandle
            label={sharedMessages.chrome.resizeSidebar}
            width={sidebarWidth.width}
            minWidth={sidebarWidth.minWidth}
            maxWidth={sidebarWidth.maxWidth}
            controls={panelId}
            onWidthChange={sidebarWidth.setWidth}
            onReset={sidebarWidth.resetWidth}
            onResizingChange={sidebarWidth.setResizing}
          />
        </div>
      </aside>

      <main className="app-shell__main">
        <div
          className={
            isSplitShown
              ? `app-shell__panes app-shell__panes--split${splitOrientation === 'horizontal' ? ' app-shell__panes--horizontal' : ''}`
              : 'app-shell__panes'
          }
          inert={isGraphOpen}
          {...noteDrop.handlers}
        >
          {renderPanes()}
        </div>

        {mainView.kind === 'graph' ? (
          <div className="app-shell__overlay">
            <GraphViewLoader
              key={`${mainView.scope}-${selectedNoteId ?? 'none'}`}
              centerNoteId={selectedNoteId}
              initialScope={mainView.scope}
              revision={notesRevision}
              closeShortcut={graphShortcut}
              onOpenNote={openNote}
              onCreateNote={title => void handleCreateNoteTitled(title)}
              onClose={() => setMainView({ kind: 'editor' })}
            />
          </div>
        ) : null}

        <TideTransition
          runId={tide.run?.id ?? null}
          isSettled={tide.run?.isSettled ?? false}
          titles={noteTitles}
          onCovered={tide.handleCovered}
          onFinished={tide.handleFinished}
        />

        {infoMessage ? (
          <div
            className="app-shell__toast app-shell__toast--info"
            role="status"
          >
            <Icon name="check" size={14} />
            <span>{infoMessage}</span>
            <IconButton
              icon="close"
              size="sm"
              label={sharedMessages.actions.dismiss}
              onClick={() => setInfoMessage(null)}
            />
          </div>
        ) : null}

        {notesExport.notice ? (
          <div
            className={
              notesExport.notice.tone === EXPORT_NOTICE_TONES.error
                ? 'app-shell__toast'
                : 'app-shell__toast app-shell__toast--info'
            }
            role={
              notesExport.notice.tone === EXPORT_NOTICE_TONES.error
                ? 'alert'
                : 'status'
            }
          >
            <Icon
              name={
                notesExport.notice.tone === EXPORT_NOTICE_TONES.success
                  ? 'check'
                  : notesExport.notice.tone === EXPORT_NOTICE_TONES.progress
                    ? 'fileDownload'
                    : 'alert'
              }
              size={14}
            />
            <span>{notesExport.notice.message}</span>
            <IconButton
              icon="close"
              size="sm"
              label={sharedMessages.actions.dismiss}
              onClick={notesExport.dismissNotice}
            />
          </div>
        ) : null}

        {appZoom.isIndicatorVisible ? (
          <div className="app-shell__zoom-indicator">
            <ZoomIndicator
              percent={appZoom.percent}
              isDefault={appZoom.isDefault}
              canZoomIn={appZoom.canZoomIn}
              canZoomOut={appZoom.canZoomOut}
              labels={{
                region: sharedMessages.chrome.zoom.region,
                zoomIn: sharedMessages.chrome.zoom.zoomIn(
                  shortcutLabel(SHORTCUT_IDS.zoomIn, isMac)
                ),
                zoomOut: sharedMessages.chrome.zoom.zoomOut(
                  shortcutLabel(SHORTCUT_IDS.zoomOut, isMac)
                ),
                resetZoom: sharedMessages.chrome.zoom.resetZoom(
                  shortcutLabel(SHORTCUT_IDS.resetZoom, isMac)
                ),
                level: sharedMessages.chrome.zoom.level
              }}
              onZoomIn={appZoom.zoomIn}
              onZoomOut={appZoom.zoomOut}
              onReset={appZoom.resetZoom}
              onPointerEnter={appZoom.pauseIndicator}
              onPointerLeave={appZoom.resumeIndicator}
              onFocusCapture={appZoom.pauseIndicator}
              onBlurCapture={appZoom.resumeIndicator}
            />
          </div>
        ) : null}

        {appUpdater.showUpdateToast && appUpdater.availableUpdate ? (
          <div
            className="app-shell__toast app-shell__toast--info"
            role="status"
          >
            <Icon name="download" size={14} />
            <span>
              {updateMessages.toastAvailable(
                appUpdater.availableUpdate.version
              )}
            </span>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                openSettings('about');
                void pendingEdits
                  .flushAll()
                  .then(() => appUpdater.installNow());
              }}
            >
              {updateMessages.toastUpdateAction}
            </Button>
            <IconButton
              icon="close"
              size="sm"
              label={sharedMessages.actions.dismiss}
              onClick={appUpdater.dismissToast}
            />
          </div>
        ) : null}

        {errorMessage ? (
          <div className="app-shell__toast" role="alert">
            <Icon name="alert" size={14} />
            <span>{errorMessage}</span>
            <IconButton
              icon="close"
              size="sm"
              label={sharedMessages.actions.dismiss}
              onClick={() => setErrorMessage(null)}
            />
          </div>
        ) : null}
      </main>

      <SettingsDialog
        isOpen={isSettingsOpen}
        isVimModeEnabled={vimModeSetting.setting}
        onVimModeChange={vimModeSetting.changeSetting}
        editorMode={editorModeSetting.setting}
        onEditorModeChange={editorModeSetting.changeSetting}
        isCallDetectionEnabled={callDetectionSetting.isEnabled}
        onCallDetectionChange={callDetectionSetting.changeEnabled}
        showTransparency={!isWindows}
        isTransparencyEnabled={transparencySetting.setting.enabled}
        onTransparencyChange={transparencySetting.setEnabled}
        transparencyIntensity={transparencySetting.setting.intensity}
        onTransparencyIntensityChange={transparencySetting.setIntensity}
        zoom={{
          percent: appZoom.percent,
          isDefault: appZoom.isDefault,
          canZoomIn: appZoom.canZoomIn,
          canZoomOut: appZoom.canZoomOut,
          onZoomIn: appZoom.zoomIn,
          onZoomOut: appZoom.zoomOut,
          onReset: appZoom.resetZoom
        }}
        isExporting={notesExport.isExporting}
        onExportAll={notesExport.exportAll}
        onExportAllPdf={notesExport.exportAllPdf}
        shortcuts={describeShortcuts(isMac)}
        statsPanel={<NoteStatsPanel revision={notesRevision} />}
        mcpPanel={<McpSetupPanel />}
        initialSection={settingsInitialSection}
        aboutPanel={
          <AboutPanel
            currentVersion={appUpdater.currentVersion}
            status={appUpdater.status}
            availableUpdate={appUpdater.availableUpdate}
            progress={appUpdater.progress}
            errorMessage={appUpdater.errorMessage}
            onCheckForUpdates={() => void appUpdater.checkNow()}
            onInstallUpdate={() => {
              void pendingEdits.flushAll().then(() => appUpdater.installNow());
            }}
            onOpenExternalUrl={url => void openExternalUrl(url)}
          />
        }
        onClose={() => setIsSettingsOpen(false)}
      />

      <CommandPaletteDialog
        isOpen={isPaletteOpen}
        source={paletteSource}
        untitledLabel={noteMessages.untitled}
        onClose={() => setIsPaletteOpen(false)}
        onRunCommand={handleRunPaletteCommand}
        onOpenNote={openNote}
      />

      <FallingLeavesOverlay isActive={isLeavesOn} />

      {groupDialog ? (
        <GroupNameDialog
          key={groupDialog.mode === 'rename' ? groupDialog.groupId : 'create'}
          mode={groupDialog.mode}
          initialName={groupDialog.mode === 'rename' ? groupDialog.name : ''}
          errorMessage={groupDialogError}
          isSubmitting={isGroupSubmitting}
          onSubmit={name => void handleSubmitGroup(name)}
          onClose={() => setGroupDialog(null)}
        />
      ) : null}

      <ConfirmDialog
        isOpen={noteIdPendingDelete !== null}
        title={noteMessages.deleteDialog.title}
        description={noteMessages.deleteDialog.description(
          noteTitlePendingDelete
        )}
        confirmLabel={noteMessages.deleteDialog.confirm}
        isDanger
        onConfirm={() => void handleConfirmDeleteNote()}
        onCancel={() => setNoteIdPendingDelete(null)}
      />

      <ConfirmDialog
        isOpen={groupIdPendingDelete !== null}
        title={groupMessages.deleteDialog.title}
        description={groupMessages.deleteDialog.description(
          groupNamePendingDelete
        )}
        confirmLabel={groupMessages.deleteDialog.confirm}
        isDanger
        onConfirm={() => void handleConfirmDeleteGroup()}
        onCancel={() => setGroupIdPendingDelete(null)}
      />
    </div>
  );
}
