/**
 * Persisted editing preference (`settings.editor_mode`):
 * `toggle` shows the Edit/View switch, `view_only` renders notes read-only.
 */
export const EDITOR_MODE_SETTINGS = {
  toggle: 'toggle',
  viewOnly: 'view_only'
} as const;

export type EditorModeSetting =
  (typeof EDITOR_MODE_SETTINGS)[keyof typeof EDITOR_MODE_SETTINGS];

export const DEFAULT_EDITOR_MODE_SETTING: EditorModeSetting =
  EDITOR_MODE_SETTINGS.toggle;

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
  return isEditorModeSetting(value) ? value : DEFAULT_EDITOR_MODE_SETTING;
}
