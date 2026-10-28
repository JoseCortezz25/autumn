import { EDITOR_MODES } from './editor-mode';
import type { EditorMode } from './editor-mode';

/**
 * Title-first composition rules for the open note, kept pure so the
 * workspace organism only wires them to the DOM.
 */

/**
 * The body is locked (hidden behind a hint) until the note has a title.
 * Notes that already have content are never locked, so clearing the title of
 * an existing note cannot hide its text.
 */
export function isBodyLocked(
  draftTitle: string,
  draftContent: string
): boolean {
  return draftTitle.trim().length === 0 && draftContent.length === 0;
}

/**
 * A freshly created note still carries the backend default title; show it as
 * an empty field (the placeholder reads the same) so the user types a real one.
 */
export function shouldClearDefaultTitle(
  isFreshNote: boolean,
  note: { title: string; content: string },
  defaultTitle: string
): boolean {
  return (
    isFreshNote && note.title === defaultTitle && note.content.length === 0
  );
}

export interface EditorModeInput {
  /** `true` when the persisted preference is `view_only`. */
  isViewOnly: boolean;
  /** The note was just created and has not been left yet. */
  isFreshNote: boolean;
  /** Mode chosen with the Edit/View toggle (ignored in view-only). */
  requestedMode: EditorMode;
}

/**
 * View-only renders every note read-only, except a freshly created note, which
 * stays editable until the user opens another note.
 */
export function resolveEditorMode({
  isViewOnly,
  isFreshNote,
  requestedMode
}: EditorModeInput): EditorMode {
  if (!isViewOnly) {
    return requestedMode;
  }
  return isFreshNote ? EDITOR_MODES.edit : EDITOR_MODES.view;
}
