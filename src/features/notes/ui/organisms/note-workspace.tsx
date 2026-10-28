import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useNoteDocument } from '../../hooks/use-note-document';
import type { NoteDto } from '../../api/note.contracts';
import { EDITOR_MODES } from '../../model/editor-mode';
import type { EditorMode } from '../../model/editor-mode';
import type { SaveStatus } from '../../model/note-document';
import { insertAtSelection } from '../../model/text-insertion';
import { formatNoteTimestamp } from '../../model/format-timestamp';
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

const MODE_OPTIONS: ReadonlyArray<SegmentedOption<EditorMode>> = [
  {
    value: EDITOR_MODES.edit,
    label: noteMessages.workspace.modeEdit,
    icon: 'pencil'
  },
  {
    value: EDITOR_MODES.view,
    label: noteMessages.workspace.modeView,
    icon: 'eye'
  }
];

export interface NoteWorkspaceProps {
  noteId: string;
  mode: EditorMode;
  modifierLabel: string;
  shouldFocusTitle: boolean;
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
  shouldFocusTitle,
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
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const isReady = state.kind === 'ready';

  useEffect(() => {
    if (state.kind === 'ready') {
      contentRef.current = state.draftContent;
    }
  });

  useEffect(() => {
    if (isReady && shouldFocusTitle && !hasFocusedTitleRef.current) {
      hasFocusedTitleRef.current = true;
      titleRef.current?.focus();
      titleRef.current?.select();
    }
  }, [isReady, shouldFocusTitle]);

  async function handleImageFiles(files: File[], selection: TextSelection) {
    setIsUploading(true);
    setUploadError(null);
    try {
      const imageIds = await onUploadImages(files);
      if (imageIds.length === 0) {
        return;
      }
      const markdown = imageIds.map(id => buildImageMarkdown(id)).join('\n');
      const result = insertAtSelection(
        contentRef.current,
        selection.start,
        selection.end,
        markdown,
        true
      );
      contentRef.current = result.value;
      noteDocument.editContent(result.value);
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
    if (event.key === 'Enter') {
      event.preventDefault();
      noteDocument.flush();
      if (mode === EDITOR_MODES.edit) {
        editorRef.current?.focus();
      }
    }
  }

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

  return (
    <div className="workspace">
      <header className="workspace__header">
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
        <div className="workspace__toolbar">
          <SaveStatusLabel
            label={
              isUploading ? noteMessages.workspace.uploadingImage : statusLabel
            }
            tone={isUploading ? 'busy' : statusTone(state.saveStatus)}
            title={statusTitle}
          />
          <SegmentedControl
            options={MODE_OPTIONS}
            value={mode}
            ariaLabel={noteMessages.workspace.modeLabel}
            onChange={nextMode => {
              noteDocument.flush();
              onModeChange(nextMode);
            }}
          />
        </div>
      </header>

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

      <div
        className={
          mode === EDITOR_MODES.edit
            ? 'workspace__body workspace__body--edit'
            : 'workspace__body'
        }
      >
        <div className="workspace__column">
          {mode === EDITOR_MODES.edit ? (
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
          ) : state.draftContent.trim().length === 0 ? (
            <p className="workspace__placeholder">
              {noteMessages.workspace.emptyNote(modifierLabel)}
            </p>
          ) : (
            <MarkdownPreview
              content={state.draftContent}
              resolveImageSource={resolveImageSource}
              blockedImageLabel={noteMessages.workspace.remoteImageBlocked}
              onOpenLink={handleOpenLink}
            />
          )}
        </div>
      </div>
    </div>
  );
}
