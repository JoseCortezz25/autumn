/**
 * Both modes edit the note: `raw` shows the Markdown source, `live` renders
 * Markdown inline while typing (Obsidian-style live preview).
 */
export const EDITOR_MODES = {
  raw: 'raw',
  live: 'live'
} as const;

export type EditorMode = (typeof EDITOR_MODES)[keyof typeof EDITOR_MODES];

/** Mode a note opens in. */
export const DEFAULT_EDITOR_MODE: EditorMode = EDITOR_MODES.live;

export function toggleEditorMode(mode: EditorMode): EditorMode {
  return mode === EDITOR_MODES.raw ? EDITOR_MODES.live : EDITOR_MODES.raw;
}
