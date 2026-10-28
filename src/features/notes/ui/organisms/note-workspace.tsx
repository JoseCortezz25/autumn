import { useEffect, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent } from 'react';
import { useNoteDocument } from '../../hooks/use-note-document';
import type { NoteDto } from '../../api/note.contracts';
import { EDITOR_MODES } from '../../model/editor-mode';
import type { EditorMode } from '../../model/editor-mode';
import type { SaveStatus } from '../../model/note-document';
import { insertAtSelection } from '../../model/text-insertion';
import { formatNoteTimestamp } from '../../model/format-timestamp';
import {
  isBodyLocked,
  shouldClearDefaultTitle
} from '../../model/note-composition';
import { noteMessages } from '../../messages';
import { NoteTitleInput } from '../atoms/note-title-input';
import { SaveStatusLabel } from '../atoms/save-status-label';
import { MarkdownEditor } from '../molecules/markdown-editor';
import type { TextSelection } from '../molecules/markdown-editor';
import { MarkdownPreview } from '../molecules/markdown-preview';
import { SegmentedControl } from '@/shared/ui/molecules/segmented-control';
import type { SegmentedOption } from '@/shared/ui/molecules/segmented-control';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { Icon } from '@/shared/ui/atoms/icon';
import {
  NOTACION_IMAGE_SCHEME,
  buildImageMarkdown,
  parseImageUri
} from '@/shared/markdown/notacion-image-uri';
import { toCustomSchemeUrl } from '@/shared/ipc/client';
import { openExternalUrl } from '@/shared/ipc/external-link-client';
import { getSharedErrorMessage, sharedMessages } from '@/shared/i18n/messages';
import './note-workspace.css';

function modeOptions(
  modifierLabel: string
): ReadonlyArray<SegmentedOption<EditorMode>> {
  return [
    {
      value: EDITOR_MODES.edit,
      label: noteMessages.workspace.modeEdit(modifierLabel),
      icon: 'pencil'
    },
    {
      value: EDITOR_MODES.view,
      label: noteMessages.workspace.modeView(modifierLabel),
      icon: 'eye'
    }
  ];
}

function carriesFiles(event: DragEvent<HTMLElement>): boolean {
  return event.dataTransfer.types.includes('Files');
}

function imageFilesFrom(list: FileList): File[] {
  return Array.from(list).filter(file => file.type.startsWith('image/'));
}

export interface NoteWorkspaceProps {
  noteId: string;
  mode: EditorMode;
  modifierLabel: string;
  /** Hide the Edit/View switch (view-only preference). */
  isModeToggleHidden: boolean;
  /** Just created: open with the title focused and the default title cleared. */
  isFreshNote: boolean;
  onModeChange: (mode: EditorMode) => void;
  onSaved: (note: NoteDto) => void;
  onMissing: () => void;
  /** Stores image files; resolves to image ids or rejects with a user-facing message. */
  onUploadImages: (files: File[]) => Promise<string[]>;
}

function resolveImageSource(src: string): string | null {
  const imageId = parseImageUri(src);
  return imageId ? toCustomSchemeUrl(NOTACION_IMAGE_SCHEME, imageId) : null;
}

function statusTone(status: SaveStatus): 'neutral' | 'busy' | 'error' {
  if (status === 'error') {
    return 'error';
  }
  return status === 'saving' || status === 'pending' ? 'busy' : 'neutral';
}

export function NoteWorkspace({
  noteId,
  mode,
  modifierLabel,
  isModeToggleHidden,
  isFreshNote,
  onModeChange,
  onSaved,
  onMissing,
  onUploadImages
}: NoteWorkspaceProps) {
  const noteDocument = useNoteDocument(noteId, { onSaved, onMissing });
  const { state } = noteDocument;
  const titleRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const contentRef = useRef('');
  const hasFocusedTitleRef = useRef(false);
  const dragDepthRef = useRef(0);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const isReady = state.kind === 'ready';
  const isEditing = mode === EDITOR_MODES.edit;

  useEffect(() => {
    if (state.kind === 'ready') {
      contentRef.current = state.draftContent;
    }
  });

  useEffect(() => {
    if (state.kind !== 'ready' || !isFreshNote || hasFocusedTitleRef.current) {
      return;
    }
    hasFocusedTitleRef.current = true;
    if (shouldClearDefaultTitle(true, state.saved, noteMessages.untitled)) {
      noteDocument.editTitle('');
    }
    requestAnimationFrame(() => titleRef.current?.focus());
    // Runs once per fresh note, when it first becomes ready.
  }, [isReady, isFreshNote]);

  async function handleImageFiles(
    files: File[],
    selection: TextSelection,
    isAppend = false
  ) {
    setIsUploading(true);
    setUploadError(null);
    try {
      const imageIds = await onUploadImages(files);
      if (imageIds.length === 0) {
        return;
      }
      const images = imageIds.map(id => buildImageMarkdown(id)).join('\n');
      // Appending starts a new paragraph so the image never continues a list.
      const markdown =
        isAppend && contentRef.current.trim().length > 0
          ? `\n${images}`
          : images;
      const result = insertAtSelection(
        contentRef.current,
        selection.start,
        selection.end,
        markdown,
        true
      );
      contentRef.current = result.value;
      noteDocument.editContent(result.value);
      noteDocument.flush();
      requestAnimationFrame(() => {
        editorRef.current?.focus();
        editorRef.current?.setSelectionRange(result.cursor, result.cursor);
      });
    } catch (error: unknown) {
      setUploadError(
        error instanceof Error
          ? error.message
          : sharedMessages.errors.internal_error
      );
    } finally {
      setIsUploading(false);
    }
  }

  function handleTitleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) {
      return;
    }
    event.preventDefault();
    noteDocument.flush();
    if (isEditing) {
      editorRef.current?.focus();
    }
  }

  /** Edit mode inserts at the caret; view mode (or no editor) appends at the end. */
  function insertDroppedImages(files: File[]) {
    const editor = editorRef.current;
    if (isEditing && editor) {
      void handleImageFiles(files, {
        start: editor.selectionStart,
        end: editor.selectionEnd
      });
      return;
    }
    const end = contentRef.current.length;
    void handleImageFiles(files, { start: end, end }, true);
  }

  function resetDrag() {
    dragDepthRef.current = 0;
    setIsDraggingFiles(false);
  }

  const dropZoneHandlers = {
    onDragEnter: (event: DragEvent<HTMLDivElement>) => {
      if (!carriesFiles(event)) {
        return;
      }
      event.preventDefault();
      dragDepthRef.current += 1;
      setIsDraggingFiles(true);
    },
    onDragOver: (event: DragEvent<HTMLDivElement>) => {
      if (!carriesFiles(event)) {
        return;
      }
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    },
    onDragLeave: (event: DragEvent<HTMLDivElement>) => {
      if (!carriesFiles(event)) {
        return;
      }
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setIsDraggingFiles(false);
      }
    },
    onDrop: (event: DragEvent<HTMLDivElement>) => {
      if (!carriesFiles(event)) {
        return;
      }
      event.preventDefault();
      resetDrag();
      const files = imageFilesFrom(event.dataTransfer.files);
      if (files.length > 0) {
        insertDroppedImages(files);
      }
    }
  };

  function handleOpenLink(href: string) {
    void openExternalUrl(href).catch(() => undefined);
  }

  if (state.kind === 'loading') {
    return (
      <div className="workspace workspace--centered" aria-busy="true">
        <p className="workspace__placeholder">
          {noteMessages.workspace.loading}
        </p>
      </div>
    );
  }

  if (state.kind === 'missing' || state.kind === 'loadFailed') {
    return (
      <div className="workspace workspace--centered">
        <p className="workspace__placeholder" role="alert">
          {state.kind === 'missing'
            ? noteMessages.workspace.missing
            : `${noteMessages.workspace.loadFailed} ${state.errorMessage}`}
        </p>
      </div>
    );
  }

  const statusLabel =
    state.saveStatus === 'idle'
      ? noteMessages.workspace.updatedAt(
          formatNoteTimestamp(state.saved.updatedAt, Date.now())
        )
      : noteMessages.saveStatus[state.saveStatus];
  const statusTitle =
    state.saveStatus === 'error' && state.saveErrorCode
      ? getSharedErrorMessage(state.saveErrorCode)
      : undefined;

  const isLocked = isBodyLocked(state.draftTitle, state.draftContent);
  const workspaceClasses = ['workspace'];
  if (isDraggingFiles) {
    workspaceClasses.push('workspace--dragging');
  }

  function renderBody() {
    if (state.kind !== 'ready') {
      return null;
    }
    if (isEditing) {
      return isLocked ? (
        <p className="workspace__hint">
          {noteMessages.workspace.titleFirstHint}
        </p>
      ) : (
        <MarkdownEditor
          textareaRef={editorRef}
          value={state.draftContent}
          ariaLabel={noteMessages.workspace.editorLabel}
          placeholder={noteMessages.workspace.editorPlaceholder}
          onChange={noteDocument.editContent}
          onBlur={noteDocument.flush}
          onImageFiles={(files, selection) => {
            void handleImageFiles(files, selection);
          }}
        />
      );
    }
    if (state.draftContent.trim().length === 0) {
      return (
        <p className="workspace__hint">
          {isModeToggleHidden
            ? noteMessages.workspace.emptyNoteReadOnly
            : noteMessages.workspace.emptyNote(modifierLabel)}
        </p>
      );
    }
    return (
      <MarkdownPreview
        content={state.draftContent}
        resolveImageSource={resolveImageSource}
        blockedImageLabel={noteMessages.workspace.remoteImageBlocked}
        onOpenLink={handleOpenLink}
      />
    );
  }

  return (
    <div className={workspaceClasses.join(' ')} {...dropZoneHandlers}>
      <div className="workspace__toolbar">
        <SaveStatusLabel
          label={
            isUploading ? noteMessages.workspace.uploadingImage : statusLabel
          }
          tone={isUploading ? 'busy' : statusTone(state.saveStatus)}
          title={statusTitle}
        />
        {isModeToggleHidden ? null : (
          <SegmentedControl
            options={modeOptions(modifierLabel)}
            value={mode}
            ariaLabel={noteMessages.workspace.modeLabel}
            isIconOnly
            onChange={nextMode => {
              noteDocument.flush();
              onModeChange(nextMode);
            }}
          />
        )}
      </div>

      <div className="workspace__scroller">
        <article
          className={
            isEditing
              ? 'workspace__document workspace__document--edit'
              : 'workspace__document'
          }
        >
          <div className="workspace__icon" aria-hidden="true">
            <Icon name="note" size={26} />
          </div>

          {isEditing ? (
            <NoteTitleInput
              ref={titleRef}
              aria-label={noteMessages.workspace.titleLabel}
              placeholder={noteMessages.workspace.titlePlaceholder}
              value={state.draftTitle}
              maxLength={200}
              onChange={event => noteDocument.editTitle(event.target.value)}
              onBlur={noteDocument.flush}
              onKeyDown={handleTitleKeyDown}
            />
          ) : (
            <h1 className="workspace__title">
              {state.draftTitle.trim() || noteMessages.untitled}
            </h1>
          )}

          {state.hasConflictNotice || uploadError ? (
            <div className="workspace__notices">
              {state.hasConflictNotice ? (
                <div className="workspace__notice" role="status">
                  <Icon name="alert" size={14} />
                  <span>{noteMessages.workspace.conflictNotice}</span>
                  <IconButton
                    icon="close"
                    size="sm"
                    label={sharedMessages.actions.dismiss}
                    onClick={noteDocument.dismissNotice}
                  />
                </div>
              ) : null}
              {uploadError ? (
                <div
                  className="workspace__notice workspace__notice--error"
                  role="alert"
                >
                  <Icon name="alert" size={14} />
                  <span>{uploadError}</span>
                  <IconButton
                    icon="close"
                    size="sm"
                    label={sharedMessages.actions.dismiss}
                    onClick={() => setUploadError(null)}
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="workspace__body">{renderBody()}</div>
        </article>
      </div>

      {isDraggingFiles ? (
        <div className="workspace__drop-zone" aria-hidden="true">
          <div className="workspace__drop-card">
            <Icon name="image" size={22} />
            <strong>{noteMessages.workspace.dropImageTitle}</strong>
            <span>
              {isEditing
                ? noteMessages.workspace.dropImageAtCursor
                : noteMessages.workspace.dropImageAtEnd}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
