/** Wire contracts mirroring `src-tauri/src/features/theme/dto.rs`. */
export interface ThemeDto {
  theme: string;
}

export interface EditorModeDto {
  editorMode: string;
}

export interface VimModeDto {
  enabled: boolean;
}

export interface TransparencyDto {
  enabled: boolean;
  intensity: string;
}
