/**
 * Persisted editing preference (`settings.editor_mode`). Both values edit
 * notes: `toggle` shows the Raw/Live switch, `live_only` hides it and always
 * edits with the live preview.
 */
export const EDITOR_MODE_SETTINGS = {
  toggle: 'toggle',
  liveOnly: 'live_only'
} as const;

export type EditorModeSetting =
  (typeof EDITOR_MODE_SETTINGS)[keyof typeof EDITOR_MODE_SETTINGS];

export const DEFAULT_EDITOR_MODE_SETTING: EditorModeSetting =
  EDITOR_MODE_SETTINGS.toggle;

/** Value written by earlier builds; the Rust core already reads it as `live_only`. */
const LEGACY_VIEW_ONLY = 'view_only';

export function isEditorModeSetting(
  value: unknown
): value is EditorModeSetting {
  return (
    typeof value === 'string' &&
    (Object.values(EDITOR_MODE_SETTINGS) as string[]).includes(value)
  );
}

/** Unknown or missing wire values fall back to the default, like the Rust core. */
export function parseEditorModeSetting(value: unknown): EditorModeSetting {
  if (value === LEGACY_VIEW_ONLY) {
    return EDITOR_MODE_SETTINGS.liveOnly;
  }
  return isEditorModeSetting(value) ? value : DEFAULT_EDITOR_MODE_SETTING;
}
