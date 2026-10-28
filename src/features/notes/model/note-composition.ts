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
  /** `true` when the persisted preference is `live_only`. */
  isLiveOnly: boolean;
  /** Mode chosen with the Raw/Live toggle (ignored in live-only). */
  requestedMode: EditorMode;
}

/** Live-only always edits with the live preview; otherwise the toggle decides. */
export function resolveEditorMode({
  isLiveOnly,
  requestedMode
}: EditorModeInput): EditorMode {
  return isLiveOnly ? EDITOR_MODES.live : requestedMode;
}
