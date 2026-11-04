import { EDITOR_MODES } from './editor-mode';
import type { EditorMode } from './editor-mode';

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
