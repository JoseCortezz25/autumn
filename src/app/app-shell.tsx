import { useRef, useState } from 'react';
import { useNoteList } from '@/features/notes/hooks/use-note-list';
import { useNotesChanged } from '@/features/notes/hooks/use-notes-changed';
import { NoteSidebar } from '@/features/notes/ui/organisms/note-sidebar';
import { NoteWorkspace } from '@/features/notes/ui/organisms/note-workspace';
import { EmptyState } from '@/features/notes/ui/molecules/empty-state';
import {
  EDITOR_MODES,
  toggleEditorMode
} from '@/features/notes/model/editor-mode';
import type { EditorMode } from '@/features/notes/model/editor-mode';
import { noteMessages } from '@/features/notes/messages';
import { useGroupList } from '@/features/groups/hooks/use-group-list';
import { GroupNameDialog } from '@/features/groups/ui/organisms/group-name-dialog';
import { groupMessages } from '@/features/groups/messages';
import { useImageUpload } from '@/features/images/hooks/use-image-upload';
import { ThemeToggle } from '@/features/theme/ui/molecules/theme-toggle';
import type { ThemeControl } from '@/features/theme/hooks/use-theme';
import { ConfirmDialog } from '@/shared/ui/molecules/confirm-dialog';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { Icon } from '@/shared/ui/atoms/icon';
import { toAppError } from '@/shared/ipc/app-error';
import { ERROR_CODES } from '@/shared/ipc/contracts';
import { getSharedErrorMessage, sharedMessages } from '@/shared/i18n/messages';
import { isMacPlatform, useAppShortcuts } from './use-app-shortcuts';
import './app-shell.css';

type GroupDialogState =
  { mode: 'create' } | { mode: 'rename'; groupId: string; name: string };

export interface AppShellProps {
  theme: ThemeControl;
}

function userFacingError(error: unknown): string {
  const appError = toAppError(error);
  return appError.code === ERROR_CODES.validationFailed
    ? appError.message
    : getSharedErrorMessage(appError.code);
}

export function AppShell({ theme }: AppShellProps) {
  const noteList = useNoteList();
  const groupList = useGroupList();
  const imageUpload = useImageUpload();
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [createdNoteId, setCreatedNoteId] = useState<string | null>(null);
  const [editorModes, setEditorModes] = useState<Record<string, EditorMode>>(
    {}
  );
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

  const modifierLabel = isMacPlatform() ? '⌘' : 'Ctrl+';
  const selectedMode: EditorMode = selectedNoteId
    ? (editorModes[selectedNoteId] ?? EDITOR_MODES.view)
    : EDITOR_MODES.view;

  function setModeFor(noteId: string, mode: EditorMode) {
    setEditorModes(previous => ({ ...previous, [noteId]: mode }));
  }

  function refreshAll() {
    void noteList.refresh();
    void groupList.refresh().catch(() => undefined);
  }

  useNotesChanged(refreshAll);

  async function handleCreateNote(groupId: string | null) {
    try {
      const note = await noteList.create(groupId ? { groupId } : {});
      setModeFor(note.id, EDITOR_MODES.edit);
      setCreatedNoteId(note.id);
      setSelectedNoteId(note.id);
      if (noteList.isSearching) {
        noteList.setQuery('');
      }
    } catch (error: unknown) {
      setErrorMessage(userFacingError(error));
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
    } catch (error: unknown) {
      setErrorMessage(userFacingError(error));
      refreshAll();
    }
  }

  function handleSelectNote(noteId: string) {
    setCreatedNoteId(null);
    setSelectedNoteId(noteId);
  }

  function handleNoteMissing(noteId: string) {
    setSelectedNoteId(current => (current === noteId ? null : current));
    void noteList.refresh();
  }

  useAppShortcuts({
    onNewNote: () => {
      void handleCreateNote(null);
    },
    onToggleEditorMode: () => {
      if (selectedNoteId) {
        setModeFor(selectedNoteId, toggleEditorMode(selectedMode));
      }
    },
    onFocusSearch: () => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    }
  });

  const noteTitlePendingDelete =
    noteList.notes.find(note => note.id === noteIdPendingDelete)?.title ??
    noteMessages.untitled;
  const groupNamePendingDelete =
    groupList.groups.find(group => group.id === groupIdPendingDelete)?.name ??
    '';

  return (
    <div className="app-shell">
      <aside className="app-shell__sidebar">
        <NoteSidebar
          notes={noteList.notes}
          groups={groupList.groups}
          query={noteList.query}
          isSearching={noteList.isSearching}
          status={noteList.status}
          selectedNoteId={selectedNoteId}
          searchInputRef={searchInputRef}
          footer={<ThemeToggle mode={theme.mode} onChange={theme.changeMode} />}
          onQueryChange={noteList.setQuery}
          onRetry={refreshAll}
          onSelectNote={handleSelectNote}
          onCreateNote={groupId => void handleCreateNote(groupId)}
          onCreateGroup={() => {
            setGroupDialogError(null);
            setGroupDialog({ mode: 'create' });
          }}
          onRenameGroup={groupId => {
            const group = groupList.groups.find(item => item.id === groupId);
            if (group) {
              setGroupDialogError(null);
              setGroupDialog({ mode: 'rename', groupId, name: group.name });
            }
          }}
          onDeleteGroup={setGroupIdPendingDelete}
          onDeleteNote={setNoteIdPendingDelete}
          onMoveNote={(noteId, groupId) => void handleMoveNote(noteId, groupId)}
        />
      </aside>

      <main className="app-shell__main">
        {selectedNoteId ? (
          <NoteWorkspace
            key={selectedNoteId}
            noteId={selectedNoteId}
            mode={selectedMode}
            modifierLabel={modifierLabel}
            shouldFocusTitle={createdNoteId === selectedNoteId}
            onModeChange={mode => setModeFor(selectedNoteId, mode)}
            onSaved={() => void noteList.refresh()}
            onMissing={() => handleNoteMissing(selectedNoteId)}
            onUploadImages={files =>
              imageUpload.uploadImages(files, selectedNoteId)
            }
          />
        ) : (
          <div className="app-shell__empty">
            <EmptyState
              title={noteMessages.workspace.emptyTitle}
              description={noteMessages.workspace.emptyDescription}
              hint={noteMessages.workspace.emptyShortcut(modifierLabel)}
              actionLabel={noteMessages.sidebar.newNote}
              onAction={() => void handleCreateNote(null)}
            />
          </div>
        )}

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
