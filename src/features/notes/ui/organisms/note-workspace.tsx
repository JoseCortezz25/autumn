import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent, Ref } from 'react';
import { useNoteDocument } from '../../hooks/use-note-document';
import { useNoteTitles } from '../../hooks/use-note-titles';
import { useBacklinks } from '../../hooks/use-backlinks';
import { useBackToTop } from '../../hooks/use-back-to-top';
import { usePageWidth } from '../../hooks/use-page-width';
import { useLinkPreviews } from '../../hooks/use-link-previews';
import { LINK_STATES } from '../../model/link-resolution';
import type { LinkResolution } from '../../model/link-resolution';
import { PAGE_MARKER_PLACEMENTS } from '../../api/note.contracts';
import type {
  CreateNoteRequest,
  NoteDto,
  NoteSummaryDto
} from '../../api/note.contracts';
import { countDescendants } from '../../model/note-tree';
import type { PageRemovalRequest } from '../../block-editor/extensions/page-link-node';
import type { NoteBreadcrumbItem } from '../../model/note-breadcrumb';
import { EDITOR_MODES } from '../../model/editor-mode';
import type { EditorMode } from '../../model/editor-mode';
import type { SaveStatus } from '../../model/note-document';
import { insertAtSelection } from '../../model/text-insertion';
import {
  formatNoteCreatedAt,
  formatNoteTimestamp
} from '@/shared/i18n/format-timestamp';
import { shouldClearDefaultTitle } from '../../model/note-composition';
import { noteMessages } from '../../messages';
import { SaveStatusLabel } from '../atoms/save-status-label';
import { BackToTopButton } from '../atoms/back-to-top-button';
import { NoteBodyEditor } from '../molecules/note-body-editor';
import { NoteBreadcrumb } from '../molecules/note-breadcrumb';
import { NotePageHeader } from '../molecules/note-page-header';
import { BacklinksPanel } from '../molecules/backlinks-panel';
import { ImageViewer } from '../molecules/image-viewer';
import { PageDeleteDialog } from '../molecules/page-delete-dialog';
import type {
  ImageViewerImage,
  ImageViewerLabels
} from '../molecules/image-viewer';
import type {
  MarkdownEditorHandle,
  MarkdownEditorLabels,
  TextSelection
} from '../molecules/markdown-editor';
import { MenuPopover } from '@/shared/ui/molecules/menu-popover';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { Icon } from '@/shared/ui/atoms/icon';
import {
  AUTUMN_IMAGE_SCHEME,
  buildImageMarkdown,
  parseImageUri
} from '@/shared/markdown/autumn-image-uri';
import { toCustomSchemeUrl } from '@/shared/ipc/client';
import { toAppError } from '@/shared/ipc/app-error';
import {
  createDatabaseFromTable,
  createDefaultDatabase
} from '@/features/databases';
import type { TableDatabaseSource } from '@/features/databases';
import { createMeeting, deleteMeeting } from '@/features/meetings';
import { openExternalUrl } from '@/shared/ipc/external-link-client';
import { getSharedErrorMessage, sharedMessages } from '@/shared/i18n/messages';
import './note-workspace.css';

const messages = noteMessages.workspace;

function wikilinkTitle(target: string, resolution: LinkResolution): string {
  switch (resolution.state) {
    case LINK_STATES.unresolved:
      return noteMessages.links.create(target);
    case LINK_STATES.ambiguous:
      return noteMessages.links.ambiguous(target, resolution.matchCount);
    case LINK_STATES.resolved:
      return noteMessages.links.open(target);
  }
}

const EDITOR_LABELS: MarkdownEditorLabels = {
  codeBlock: noteMessages.codeBlock,
  blockedImage: messages.remoteImageBlocked,
  brokenImage: messages.imageUnavailable,
  taskCheckbox: messages.taskCheckbox,
  tocTitle: messages.tocTitle,
  tocEmpty: messages.tocEmpty,
  imageResize: messages.imageResize,
  tableColumnResize: messages.tableColumnResize,
  tableAddRow: messages.tableAddRow,
  tableAddRowTitle: messages.tableAddRowTitle,
  imageOpen: messages.imageOpen,
  imageOptions: messages.imageOptions,
  imageCopy: {
    copy: messages.imageCopy,
    copied: messages.imageCopied,
    failed: messages.imageCopyFailed
  },
  imageWidth: messages.imageWidth,
  imageSize: messages.imageSize,
  wikilinkTitle,
  linkChipName: noteMessages.linkChip.name,
  formatting: noteMessages.formatting,
  callout: noteMessages.callout,
  find: noteMessages.find,
  pageLink: noteMessages.pageLink
};

const IMAGE_VIEWER_LABELS: ImageViewerLabels = {
  ...messages.imageViewer,
  close: sharedMessages.actions.close
};

function carriesFiles(event: DragEvent<HTMLElement>): boolean {
  return event.dataTransfer.types.includes('Files');
}

/** Titles are one line: pasted line breaks become spaces. */
function singleLineTitle(value: string): string {
  return value.replace(/\r\n?|\n/g, ' ');
}

function imageFilesFrom(list: FileList): File[] {
  return Array.from(list).filter(file => file.type.startsWith('image/'));
}

/** Only app-stored images load; anything else is shown as blocked (CSP). */
function resolveImageSource(src: string): string | null {
  const imageId = parseImageUri(src);
  return imageId ? toCustomSchemeUrl(AUTUMN_IMAGE_SCHEME, imageId) : null;
}

function handleOpenLink(href: string) {
  void openExternalUrl(href).catch(() => undefined);
}

/** Imperative surface the app shell uses for app-wide shortcuts. */
export interface NoteWorkspaceHandle {
  /**
   * Opens find in the note's editor. `false` when there is no editor to
   * search (still loading or missing).
   */
  openFind: () => boolean;
  /**
   * Moves keyboard focus into the note's editor. `false` when there is no
   * editor to focus (same cases as `openFind`).
   */
  focusEditor: () => boolean;
}

export interface NoteWorkspaceProps {
  noteId: string;
  shouldFocusEditor?: boolean;
  onEditorFocused?: () => void;
  handleRef?: Ref<NoteWorkspaceHandle>;
  mode: EditorMode;
  modifierLabel: string;
  /** Hide the Raw/Live switch (live-only preference). */
  isModeToggleHidden: boolean;
  /** Just created: open with the title focused and the default title cleared. */
  isFreshNote: boolean;
  isExporting: boolean;
  onModeChange: (mode: EditorMode) => void;
  onSaved: (note: NoteDto) => void;
  /**
   * The title shown in the page while it is typed (saved only on commit), or
   * `null` once the page closes: lets the tab follow the title live.
   */
  onTitleDraftChange?: (title: string | null) => void;
  onMissing: () => void;
  onExport: () => void;
  onExportPdf: () => void;
  /** Stores image files; resolves to image ids or rejects with a user-facing message. */
  onUploadImages: (files: File[]) => Promise<string[]>;
  /** Copies a stored image to the clipboard; call it from the click itself. */
  onCopyImage: (imageId: string) => Promise<void>;
  /** A `[[target]]` link was activated (open, or create when unresolved). */
  onOpenWikilink: (target: string) => void;
  /** A linked-mention entry was activated. */
  onOpenNote: (noteId: string) => void;
  /** Show the graph centred on this note. */
  onOpenLocalGraph: () => void;
  /** Ancestor trail shown above the title (root first, this note last). */
  breadcrumb: ReadonlyArray<NoteBreadcrumbItem>;
  /**
   * The listed notes (pages and rows): titles and sub-pages of a page whose
   * block is removed, for the delete confirmation.
   */
  notes: ReadonlyArray<NoteSummaryDto>;
  /** Creates a note (`/page`: a child page of this note). */
  onCreatePage: (request: CreateNoteRequest) => Promise<NoteDto>;
  /** Opens a page `/page` just created, with its title focused. */
  onOpenCreatedPage: (noteId: string) => void;
  /** Deletes pages (and everything below them) after the user confirmed. */
  onDeletePages: (noteIds: ReadonlyArray<string>) => Promise<void>;
}

/** A page's title for the delete confirmation ("Untitled" when empty). */
function pageTitleOf(
  notes: ReadonlyArray<NoteSummaryDto>,
  pageId: string
): string {
  const title = notes.find(note => note.id === pageId)?.title.trim() ?? '';
  return title === '' ? noteMessages.pageLink.untitled : title;
}

function statusTone(status: SaveStatus): 'neutral' | 'busy' | 'error' {
  if (status === 'error') {
    return 'error';
  }
  return status === 'saving' || status === 'pending' ? 'busy' : 'neutral';
}

export function NoteWorkspace({
  noteId,
  shouldFocusEditor,
  onEditorFocused,
  handleRef,
  mode,
  modifierLabel,
  isModeToggleHidden,
  isFreshNote,
  isExporting,
  onModeChange,
  onSaved,
  onTitleDraftChange,
  onMissing,
  onExport,
  onExportPdf,
  onUploadImages,
  onCopyImage,
  onOpenWikilink,
  onOpenNote,
  onOpenLocalGraph,
  breadcrumb,
  notes,
  onCreatePage,
  onOpenCreatedPage,
  onDeletePages
}: NoteWorkspaceProps) {
  const { isFullWidth, toggleFullWidth } = usePageWidth(noteId);
  const noteTitles = useNoteTitles();
  const linkPreviews = useLinkPreviews();
  const backlinks = useBacklinks(noteId);
  const savedTitleRef = useRef<string | null>(null);
  const noteDocument = useNoteDocument(noteId, {
    onSaved: note => {
      // A rename changes which links resolve here (and may rewrite others).
      if (
        savedTitleRef.current !== null &&
        savedTitleRef.current !== note.title
      ) {
        noteTitles.refresh();
        backlinks.refresh();
      }
      savedTitleRef.current = note.title;
      onSaved(note);
    },
    onMissing
  });
  const { state } = noteDocument;
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const editorRef = useRef<MarkdownEditorHandle>(null);
  const contentRef = useRef('');
  const hasFocusedTitleRef = useRef(false);
  const dragDepthRef = useRef(0);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [viewedImage, setViewedImage] = useState<ImageViewerImage | null>(null);
  const [pageRemoval, setPageRemoval] = useState<PageRemovalRequest | null>(
    null
  );

  const isReady = state.kind === 'ready';
  const scrollerRef = useRef<HTMLDivElement>(null);
  const backToTop = useBackToTop(scrollerRef, isReady, noteId);

  function handleCopyImage(src: string): Promise<void> {
    const imageId = parseImageUri(src);
    return imageId
      ? onCopyImage(imageId)
      : Promise.reject(new Error('Only stored images can be copied.'));
  }

  function handleBackToTop(isKeyboard: boolean) {
    backToTop.scrollToTop();
    if (isKeyboard) {
      // The button hides at the top: keep keyboard focus on the page.
      titleRef.current?.focus({ preventScroll: true });
    }
  }

  const titleDraftChangeRef = useRef(onTitleDraftChange);
  useEffect(() => {
    titleDraftChangeRef.current = onTitleDraftChange;
  });
  const draftTitle = state.kind === 'ready' ? state.draftTitle : null;
  useEffect(() => {
    if (draftTitle !== null) {
      titleDraftChangeRef.current?.(draftTitle);
    }
  }, [draftTitle]);
  useEffect(() => () => titleDraftChangeRef.current?.(null), []);

  useEffect(() => {
    if (state.kind === 'ready') {
      contentRef.current = state.draftContent;
      savedTitleRef.current ??= state.saved.title;
    }
  });

  async function handleCreateDatabase(): Promise<string> {
    try {
      return await createDefaultDatabase(noteId);
    } catch (error: unknown) {
      setUploadError(getSharedErrorMessage(toAppError(error).code));
      throw error;
    }
  }

  /** `/meeting`: creates a meeting hosted by this note; the editor inserts its block. */
  async function handleCreateMeeting(): Promise<string> {
    try {
      const meeting = await createMeeting(noteId);
      return meeting.id;
    } catch (error: unknown) {
      setUploadError(getSharedErrorMessage(toAppError(error).code));
      throw error;
    }
  }

  /**
   * A meeting `/meeting` created whose block was never inserted: deleted, so
   * no meeting is left without a block. If that fails, Rust logs it (meeting
   * id and error code) and the empty draft stays hosted by this note: it is
   * listed by `list_meetings_for_note` and deleted with the note (contract
   * §14.2). Nothing retries it.
   */
  function handleMeetingNotInserted(meetingId: string) {
    void deleteMeeting(meetingId).catch(() => undefined);
  }

  /** "Turn into database" on a table: the database is created from its cells. */
  async function handleCreateDatabaseFromTable(
    source: TableDatabaseSource
  ): Promise<string> {
    try {
      return await createDatabaseFromTable(noteId, source);
    } catch (error: unknown) {
      setUploadError(getSharedErrorMessage(toAppError(error).code));
      throw error;
    }
  }
  /** `/page`: creates the child page; the editor inserts its block. */
  async function handleCreatePage(): Promise<string> {
    const groupId = state.kind === 'ready' ? state.saved.groupId : null;
    try {
      const page = await onCreatePage({
        parentId: noteId,
        pageMarker: PAGE_MARKER_PLACEMENTS.insertedByCaller,
        ...(groupId === null ? {} : { groupId })
      });
      noteTitles.refresh();
      return page.id;
    } catch (error: unknown) {
      setUploadError(getSharedErrorMessage(toAppError(error).code));
      throw error;
    }
  }

  /** Saves the block `/page` inserted, then opens the new page. */
  async function handlePageCreated(pageId: string) {
    await noteDocument.save();
    onOpenCreatedPage(pageId);
  }

  /**
   * The user confirmed: the held-back edit applies, the note is saved
   * without the blocks, then the pages are deleted. A note changed since the
   * edit keeps its blocks and deletes nothing.
   */
  async function handleConfirmPageRemoval() {
    const removal = pageRemoval;
    setPageRemoval(null);
    if (!removal?.apply()) {
      return;
    }
    const isSaved = await noteDocument.save();
    if (!isSaved) {
      setUploadError(noteMessages.pageDeleteDialog.failed);
      return;
    }
    try {
      await onDeletePages(removal.noteIds);
    } catch {
      setUploadError(noteMessages.pageDeleteDialog.failed);
    }
  }

  function handleOpenWikilink(target: string) {
    noteDocument.flush();
    onOpenWikilink(target);
  }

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

  useEffect(() => {
    if (!isReady || !shouldFocusEditor) return;
    const frame = requestAnimationFrame(() => {
      editorRef.current?.focus();
      onEditorFocused?.();
    });
    return () => cancelAnimationFrame(frame);
  }, [isReady, shouldFocusEditor, onEditorFocused]);

  useImperativeHandle(handleRef, () => ({
    openFind: () => isReady && (editorRef.current?.openFind() ?? false),
    focusEditor: () => {
      const editor = editorRef.current;
      if (!isReady || !editor) {
        return false;
      }
      editor.focus();
      return true;
    }
  }));

  /**
   * Inserts uploaded images at `selection` (the caret when the files
   * arrived) as a paragraph of their own, one image per line.
   */
  async function handleImageFiles(files: File[], selection: TextSelection) {
    setIsUploading(true);
    setUploadError(null);
    try {
      const imageIds = await onUploadImages(files);
      if (imageIds.length === 0) {
        return;
      }
      const images = imageIds.map(id => buildImageMarkdown(id)).join('\n');
      const result = insertAtSelection(
        contentRef.current,
        selection.start,
        selection.end,
        images,
        true
      );
      const editor = editorRef.current;
      if (editor) {
        editor.applyEdit(result.value, result.cursor);
      } else {
        contentRef.current = result.value;
        noteDocument.editContent(result.value);
      }
      noteDocument.flush();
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

  function handleTitleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) {
      return;
    }
    event.preventDefault();
    noteDocument.flush();
    requestAnimationFrame(() => editorRef.current?.focus());
  }

  /** Inserts at the caret; without an editor yet, appends to the body. */
  function insertDroppedImages(files: File[]) {
    const editor = editorRef.current;
    const end = contentRef.current.length;
    void handleImageFiles(
      files,
      editor ? editor.getSelection() : { start: end, end }
    );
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

  if (state.kind === 'loading') {
    return (
      <div className="workspace workspace--centered" aria-busy="true">
        <p className="workspace__placeholder">{messages.loading}</p>
      </div>
    );
  }

  if (state.kind === 'missing' || state.kind === 'loadFailed') {
    return (
      <div className="workspace workspace--centered">
        <p className="workspace__placeholder" role="alert">
          {state.kind === 'missing'
            ? messages.missing
            : `${messages.loadFailed} ${state.errorMessage}`}
        </p>
      </div>
    );
  }

  const editedLabel = messages.updatedAt(
    formatNoteTimestamp(state.saved.updatedAt, Date.now())
  );
  // The toolbar only reports a save in progress or failed.
  const activityLabel =
    state.saveStatus === 'idle' || state.saveStatus === 'saved'
      ? ''
      : noteMessages.saveStatus[state.saveStatus];
  const nextMode =
    mode === EDITOR_MODES.raw ? EDITOR_MODES.live : EDITOR_MODES.raw;
  const statusTitle =
    state.saveStatus === 'error' && state.saveErrorCode
      ? getSharedErrorMessage(state.saveErrorCode)
      : undefined;

  const workspaceClasses = ['workspace'];
  if (isFullWidth) {
    workspaceClasses.push('workspace--full-width');
  }
  if (isDraggingFiles) {
    workspaceClasses.push('workspace--dragging');
  }

  return (
    <div className={workspaceClasses.join(' ')} {...dropZoneHandlers}>
      <div className="workspace__toolbar">
        <SaveStatusLabel
          label={isUploading ? messages.uploadingImage : activityLabel}
          tone={isUploading ? 'busy' : statusTone(state.saveStatus)}
          title={statusTitle}
        />
        {isModeToggleHidden ? null : (
          <IconButton
            icon={nextMode === EDITOR_MODES.raw ? 'code' : 'eye'}
            label={
              nextMode === EDITOR_MODES.raw
                ? messages.modeRaw(modifierLabel)
                : messages.modeLive(modifierLabel)
            }
            onClick={() => {
              noteDocument.flush();
              onModeChange(nextMode);
            }}
          />
        )}
        <MenuPopover
          triggerSize="md"
          triggerLabel={messages.noteOptions}
          entries={[
            {
              kind: 'item',
              id: 'full-width',
              label: messages.fullWidth,
              icon: 'fitWidth',
              isSwitchOn: isFullWidth,
              onSelect: toggleFullWidth
            },
            {
              kind: 'item',
              id: 'local-graph',
              label: messages.localGraph,
              icon: 'graph',
              onSelect: () => {
                noteDocument.flush();
                onOpenLocalGraph();
              }
            },
            { kind: 'separator', id: 'before-export' },
            { kind: 'heading', id: 'export', label: messages.exportMenu },
            {
              kind: 'item',
              id: 'export-markdown',
              label: noteMessages.exportFormats.markdown,
              icon: 'code',
              isDisabled: isExporting,
              onSelect: () => {
                noteDocument.flush();
                onExport();
              }
            },
            {
              kind: 'item',
              id: 'export-pdf',
              label: noteMessages.exportFormats.pdf,
              icon: 'fileDownload',
              isDisabled: isExporting,
              onSelect: () => {
                noteDocument.flush();
                onExportPdf();
              }
            },
            { kind: 'separator', id: 'before-edited' },
            { kind: 'heading', id: 'edited', label: editedLabel }
          ]}
        />
      </div>

      <div ref={scrollerRef} className="workspace__scroller">
        <article className="workspace__document">
          <div className="workspace__breadcrumb">
            <NoteBreadcrumb
              items={breadcrumb}
              onSelect={onOpenNote}
              labels={noteMessages.breadcrumb}
            />
          </div>

          <NotePageHeader
            noteIcon={state.saved.icon}
            noteIconColor={state.saved.iconColor}
            iconChangeLabel={noteMessages.noteIcon.changeLabel}
            pickerLabels={noteMessages.noteIcon.picker}
            onIconChange={(icon, iconColor) => {
              void noteDocument.setIcon(icon, iconColor);
            }}
            titleRef={titleRef}
            created={{
              label: messages.createdAt(
                formatNoteCreatedAt(state.saved.createdAt)
              ),
              dateTime: new Date(state.saved.createdAt).toISOString()
            }}
            titleProps={{
              'aria-label': messages.titleLabel,
              placeholder: messages.titlePlaceholder,
              value: state.draftTitle,
              maxLength: 200,
              onChange: event =>
                noteDocument.editTitle(singleLineTitle(event.target.value)),
              onBlur: noteDocument.flush,
              onKeyDown: handleTitleKeyDown
            }}
          />

          {state.hasConflictNotice || uploadError ? (
            <div className="workspace__notices">
              {state.hasConflictNotice ? (
                <div className="workspace__notice" role="status">
                  <Icon name="alert" size={14} />
                  <span>{messages.conflictNotice}</span>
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

          <div className="workspace__notes">
            <div className="workspace__body">
              <NoteBodyEditor
                handleRef={editorRef}
                value={state.draftContent}
                isLivePreview={mode === EDITOR_MODES.live}
                ariaLabel={messages.editorLabel}
                placeholder={messages.editorPlaceholder}
                labels={EDITOR_LABELS}
                linkIndex={noteTitles.index}
                resolveImageSource={resolveImageSource}
                onChange={noteDocument.editContent}
                onBlur={noteDocument.flush}
                onImageFiles={(files, selection) => {
                  void handleImageFiles(files, selection);
                }}
                onOpenLink={handleOpenLink}
                linkPreviews={linkPreviews}
                onOpenWikilink={handleOpenWikilink}
                onOpenImage={(src, alt) => setViewedImage({ src, alt })}
                onCopyImage={handleCopyImage}
                onOpenNote={onOpenNote}
                onCreateDatabase={handleCreateDatabase}
                onCreateDatabaseFromTable={handleCreateDatabaseFromTable}
                onCreateMeeting={handleCreateMeeting}
                onMeetingNotInserted={handleMeetingNotInserted}
                onCreatePage={handleCreatePage}
                onPageCreated={pageId => void handlePageCreated(pageId)}
                onPageBlocksRemoved={setPageRemoval}
              />
            </div>

            {backlinks.isLoaded ? (
              <div className="workspace__backlinks">
                <BacklinksPanel
                  title={noteMessages.backlinks.title}
                  countLabel={noteMessages.backlinks.count(
                    backlinks.items.length
                  )}
                  emptyLabel={noteMessages.backlinks.empty}
                  toggleLabel={noteMessages.backlinks.toggle}
                  items={backlinks.items.map(item => ({
                    noteId: item.note.id,
                    title: item.note.title,
                    icon: item.note.icon,
                    iconColor: item.note.iconColor,
                    snippet: item.snippet,
                    linkCountLabel: noteMessages.backlinks.linkCount(
                      item.linkCount
                    )
                  }))}
                  onOpenNote={nextNoteId => {
                    noteDocument.flush();
                    onOpenNote(nextNoteId);
                  }}
                />
              </div>
            ) : null}
          </div>
        </article>
      </div>

      <div className="workspace__back-to-top">
        <BackToTopButton
          label={messages.backToTop}
          isVisible={backToTop.isVisible}
          onActivate={handleBackToTop}
        />
      </div>

      {isDraggingFiles ? (
        <div className="workspace__drop-zone" aria-hidden="true">
          <div className="workspace__drop-card">
            <Icon name="image" size={22} />
            <strong>{messages.dropImageTitle}</strong>
            <span>{messages.dropImageAtCursor}</span>
          </div>
        </div>
      ) : null}

      <ImageViewer
        image={viewedImage}
        labels={IMAGE_VIEWER_LABELS}
        onClose={() => setViewedImage(null)}
      />

      <PageDeleteDialog
        isOpen={pageRemoval !== null}
        pageTitles={(pageRemoval?.noteIds ?? []).map(pageId =>
          pageTitleOf(notes, pageId)
        )}
        descendantCount={
          pageRemoval ? countDescendants(notes, pageRemoval.noteIds) : 0
        }
        labels={noteMessages.pageDeleteDialog}
        onConfirm={() => void handleConfirmPageRemoval()}
        onCancel={() => setPageRemoval(null)}
      />
    </div>
  );
}
