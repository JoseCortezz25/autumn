import { useRef, useState } from 'react';
import { useNoteList } from '@/features/notes/hooks/use-note-list';
import { useNoteCatalog } from '@/features/notes/hooks/use-note-catalog';
import { useNotesChanged } from '@/features/notes/hooks/use-notes-changed';
import { useWikilinkNavigation } from '@/features/notes/hooks/use-wikilink-navigation';
import { GraphViewLoader } from '@/features/graph/ui/organisms/graph-view-loader';
import { GRAPH_SCOPES } from '@/features/graph/model/graph-scope';
import type { GraphScope } from '@/features/graph/model/graph-scope';
import { NoteSidebar } from '@/features/notes/ui/organisms/note-sidebar';
import { NoteWorkspace } from '@/features/notes/ui/organisms/note-workspace';
import { HomeView } from '@/features/home/ui/organisms/home-view';
import { HomeHero } from '@/features/home/ui/molecules/home-hero';
import { homeMessages } from '@/features/home/messages';
import { formatToday } from '@/features/home/model/format-today';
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
import { resolveEditorMode } from '@/features/notes/model/note-composition';
import { ThemeToggle } from '@/features/theme/ui/molecules/theme-toggle';
import { SettingsDialog } from '@/features/theme/ui/molecules/settings-dialog';
import type { ThemeControl } from '@/features/theme/hooks/use-theme';
import type { EditorModeSettingControl } from '@/features/theme/hooks/use-editor-mode-setting';
import { EDITOR_MODE_SETTINGS } from '@/features/theme/model/editor-mode-setting';
import { themeMessages } from '@/features/theme/messages';
import { useNotesExport } from '@/features/export/hooks/use-notes-export';
import { EXPORT_NOTICE_TONES } from '@/features/export/model/export-summary';
import { ConfirmDialog } from '@/shared/ui/molecules/confirm-dialog';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { Icon } from '@/shared/ui/atoms/icon';
import { toAppError } from '@/shared/ipc/app-error';
import { ERROR_CODES } from '@/shared/ipc/contracts';
import { getSharedErrorMessage, sharedMessages } from '@/shared/i18n/messages';
import { resolveNewNoteGroupId } from '@/features/notes/model/note-sections';
import { formatNoteTimestamp } from '@/features/notes/model/format-timestamp';
import { CommandPaletteDialog } from '@/features/command-palette/ui/organisms/command-palette-dialog';
import { useAppShortcuts } from './use-app-shortcuts';
import {
  SHORTCUT_IDS,
  ariaKeyShortcuts,
  describeShortcuts,
  isMacPlatform,
  modifierLabel as formatModifier,
  shortcutKeyCaps,
  shortcutLabel
} from './app-shortcuts';
import { useFlushPendingEdits } from './use-flush-pending-edits';
import {
  PALETTE_COMMAND_IDS,
  PALETTE_THEME_COMMANDS,
  buildPaletteCommands,
  isPaletteCommandId,
  toPaletteNotes
} from './palette-commands';
import { useSidebarCollapse } from './use-sidebar-collapse';
import { usePreventFileNavigation } from './use-prevent-file-navigation';
import './app-shell.css';

type MainView = { kind: 'editor' } | { kind: 'graph'; scope: GraphScope };

type GroupDialogState =
  { mode: 'create' } | { mode: 'rename'; groupId: string; name: string };

export interface AppShellProps {
  theme: ThemeControl;
  editorModeSetting: EditorModeSettingControl;
}

function userFacingError(error: unknown): string {
  const appError = toAppError(error);
  return appError.code === ERROR_CODES.validationFailed
    ? appError.message
    : getSharedErrorMessage(appError.code);
}

export function AppShell({ theme, editorModeSetting }: AppShellProps) {
  const noteList = useNoteList();
  const groupList = useGroupList();
  const imageUpload = useImageUpload();
  const notesExport = useNotesExport();
  const noteCatalog = useNoteCatalog();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const sidebar = useSidebarCollapse();
  usePreventFileNavigation();
  useFlushPendingEdits();

  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [createdNoteId, setCreatedNoteId] = useState<string | null>(null);
  /** Last note created from the sidebar/shortcut: the sidebar reveals it. */
  const [revealNoteId, setRevealNoteId] = useState<string | null>(null);
  /** Mode chosen with the toggle; every note opens in live preview. */
  const [requestedMode, setRequestedMode] =
    useState<EditorMode>(DEFAULT_EDITOR_MODE);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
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

  const isMac = isMacPlatform();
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
  const isFreshNote =
    selectedNoteId !== null && createdNoteId === selectedNoteId;
  const selectedMode = resolveEditorMode({ isLiveOnly, requestedMode });

  function bumpNotesRevision() {
    setNotesRevision(revision => revision + 1);
  }

  function refreshAll() {
    void noteList.refresh();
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
    setSelectedNoteId(null);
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
      setRequestedMode(toggleEditorMode(selectedMode));
    }
  }

  function openCreateGroupDialog() {
    setGroupDialogError(null);
    setGroupDialog({ mode: 'create' });
  }

  function openNote(noteId: string) {
    setMainView({ kind: 'editor' });
    handleSelectNote(noteId);
  }

  async function handleCreateNoteTitled(title: string) {
    try {
      const note = await noteList.create({ title });
      setRequestedMode(DEFAULT_EDITOR_MODE);
      setCreatedNoteId(null);
      setSelectedNoteId(note.id);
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

  useNotesChanged(refreshAll);

  async function handleCreateNote(groupId: string | null) {
    try {
      const note = await noteList.create(groupId ? { groupId } : {});
      setRequestedMode(DEFAULT_EDITOR_MODE);
      setCreatedNoteId(note.id);
      setRevealNoteId(note.id);
      setSelectedNoteId(note.id);
      setMainView({ kind: 'editor' });
      bumpNotesRevision();
      if (noteList.isSearching) {
        noteList.setQuery('');
      }
    } catch (error: unknown) {
      setErrorMessage(userFacingError(error));
    }
  }

  /** "New note" without a target: lands in the open note's group. */
  function handleNewNote() {
    void handleCreateNote(
      resolveNewNoteGroupId(selectedNoteId, noteList.notes, groupList.groups)
    );
  }

  async function handleMoveNote(noteId: string, groupId: string | null) {
    try {
      await noteList.moveToGroup(noteId, groupId);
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
    if (selectedNoteId === noteId) {
      setSelectedNoteId(null);
    }
    try {
      await noteList.remove(noteId);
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
    setRequestedMode(DEFAULT_EDITOR_MODE);
    setSelectedNoteId(noteId);
  }

  function handleNoteMissing(noteId: string) {
    setSelectedNoteId(current => (current === noteId ? null : current));
    void noteList.refresh();
  }

  useAppShortcuts({
    [SHORTCUT_IDS.newNote]: handleNewNote,
    [SHORTCUT_IDS.toggleEditorMode]: toggleSelectedEditorMode,
    [SHORTCUT_IDS.focusSearch]: () => {
      sidebar.setCollapsed(false);
      requestAnimationFrame(() => {
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      });
    },
    [SHORTCUT_IDS.toggleSidebar]: sidebar.toggle,
    [SHORTCUT_IDS.openSettings]: () => setIsSettingsOpen(true),
    [SHORTCUT_IDS.toggleGraph]: () => toggleGraph(),
    [SHORTCUT_IDS.goHome]: goHome,
    [SHORTCUT_IDS.commandPalette]: togglePalette
  });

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
        setIsSettingsOpen(true);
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
      canToggleEditorMode: selectedNoteId !== null && !isLiveOnly,
      editorMode: selectedMode,
      themeMode: theme.mode,
      newNoteGroupName:
        groupList.groups.find(group => group.id === newNoteGroupId)?.name ??
        null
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

  return (
    <div
      className={
        sidebar.isCollapsed
          ? 'app-shell app-shell--sidebar-collapsed'
          : 'app-shell'
      }
    >
      <aside
        className="app-shell__sidebar"
        inert={sidebar.isCollapsed}
        aria-hidden={sidebar.isCollapsed}
      >
        <NoteSidebar
          notes={noteList.notes}
          groups={groupList.groups}
          query={noteList.query}
          isSearching={noteList.isSearching}
          status={noteList.status}
          selectedNoteId={selectedNoteId}
          searchInputRef={searchInputRef}
          footer={
            <>
              <ThemeToggle mode={theme.mode} onChange={theme.changeMode} />
              <IconButton
                icon="settings"
                label={themeMessages.settings.open(
                  shortcutLabel(SHORTCUT_IDS.openSettings, isMac)
                )}
                aria-keyshortcuts={ariaKeyShortcuts(
                  SHORTCUT_IDS.openSettings,
                  isMac
                )}
                aria-haspopup="dialog"
                onClick={() => setIsSettingsOpen(true)}
              />
            </>
          }
          collapseLabel={sharedMessages.chrome.hideSidebar(sidebarShortcut)}
          collapseKeyShortcuts={sidebarKeyShortcuts}
          graphLabel={sharedMessages.chrome.openGraph(graphShortcut)}
          homeLabel={sharedMessages.chrome.goHome(
            shortcutLabel(SHORTCUT_IDS.goHome, isMac)
          )}
          homeBrandLabel={sharedMessages.chrome.goHomeBrand(
            sharedMessages.appName
          )}
          homeKeyShortcuts={ariaKeyShortcuts(SHORTCUT_IDS.goHome, isMac)}
          isHome={isHome}
          onGoHome={goHome}
          graphKeyShortcuts={ariaKeyShortcuts(SHORTCUT_IDS.toggleGraph, isMac)}
          newNoteLabel={noteMessages.sidebar.newNoteWithShortcut(
            shortcutLabel(SHORTCUT_IDS.newNote, isMac)
          )}
          revealNoteId={revealNoteId}
          isGraphOpen={isGraphOpen}
          onCollapse={() => sidebar.setCollapsed(true)}
          onToggleGraph={() => toggleGraph()}
          onQueryChange={noteList.setQuery}
          onRetry={refreshAll}
          onSelectNote={openNote}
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
          onExportNote={notesExport.exportNote}
          onExportGroup={notesExport.exportGroup}
          onMoveNote={(noteId, groupId) => void handleMoveNote(noteId, groupId)}
        />
      </aside>

      <main className="app-shell__main">
        {sidebar.isCollapsed ? (
          <div className="app-shell__reveal">
            <IconButton
              icon="sidebar"
              label={sharedMessages.chrome.showSidebar(sidebarShortcut)}
              aria-keyshortcuts={sidebarKeyShortcuts}
              onClick={() => sidebar.setCollapsed(false)}
            />
          </div>
        ) : null}
        {mainView.kind === 'graph' ? (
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
        ) : selectedNoteId ? (
          <NoteWorkspace
            key={selectedNoteId}
            noteId={selectedNoteId}
            mode={selectedMode}
            modifierLabel={modifierLabel}
            isModeToggleHidden={isLiveOnly}
            isFreshNote={isFreshNote}
            isExporting={notesExport.isExporting}
            onExport={() => notesExport.exportNote(selectedNoteId)}
            onModeChange={setRequestedMode}
            onSaved={() => {
              void noteList.refresh();
              bumpNotesRevision();
            }}
            onOpenWikilink={target =>
              void wikilinkNavigation.openWikilink(target)
            }
            onOpenNote={openNote}
            onOpenLocalGraph={() =>
              setMainView({ kind: 'graph', scope: GRAPH_SCOPES.local })
            }
            onMissing={() => handleNoteMissing(selectedNoteId)}
            onUploadImages={files =>
              imageUpload.uploadImages(files, selectedNoteId)
            }
          />
        ) : (
          <HomeView>
            <HomeHero
              eyebrow={formatToday(new Date())}
              title={homeMessages.title}
              description={homeMessages.description}
              actionLabel={noteMessages.sidebar.newNote}
              shortcutPrefix={homeMessages.shortcutPrefix}
              shortcutKeys={shortcutKeyCaps(SHORTCUT_IDS.newNote, isMac)}
              onAction={handleNewNote}
            />
          </HomeView>
        )}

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
        editorMode={editorModeSetting.setting}
        onEditorModeChange={editorModeSetting.changeSetting}
        isExporting={notesExport.isExporting}
        onExportAll={notesExport.exportAll}
        shortcuts={describeShortcuts(isMac)}
        statsPanel={<NoteStatsPanel revision={notesRevision} />}
        mcpPanel={<McpSetupPanel />}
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
