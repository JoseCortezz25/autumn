export const EDITOR_MODES = {
  edit: 'edit',
  view: 'view'
} as const;

export type EditorMode = (typeof EDITOR_MODES)[keyof typeof EDITOR_MODES];

export function toggleEditorMode(mode: EditorMode): EditorMode {
  return mode === EDITOR_MODES.edit ? EDITOR_MODES.view : EDITOR_MODES.edit;
}
