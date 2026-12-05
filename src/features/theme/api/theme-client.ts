import { ipcInvoke } from '@/shared/ipc/client';
import { DEFAULT_THEME_MODE, isThemeMode } from '../model/theme-mode';
import type { ThemeMode } from '../model/theme-mode';
import { parseEditorModeSetting } from '../model/editor-mode-setting';
import type { EditorModeSetting } from '../model/editor-mode-setting';
import type { EditorModeDto, ThemeDto, VimModeDto } from './theme.contracts';

function toThemeMode(dto: ThemeDto): ThemeMode {
  return isThemeMode(dto.theme) ? dto.theme : DEFAULT_THEME_MODE;
}

export async function getTheme(): Promise<ThemeMode> {
  return toThemeMode(await ipcInvoke<ThemeDto>('get_theme'));
}

export async function setTheme(theme: ThemeMode): Promise<ThemeMode> {
  return toThemeMode(
    await ipcInvoke<ThemeDto>('set_theme', { request: { theme } })
  );
}

export async function getEditorModeSetting(): Promise<EditorModeSetting> {
  const dto = await ipcInvoke<EditorModeDto>('get_editor_mode');
  return parseEditorModeSetting(dto.editorMode);
}

export async function setEditorModeSetting(
  editorMode: EditorModeSetting
): Promise<EditorModeSetting> {
  const dto = await ipcInvoke<EditorModeDto>('set_editor_mode', {
    request: { editorMode }
  });
  return parseEditorModeSetting(dto.editorMode);
}

export async function getVimModeSetting(): Promise<boolean> {
  const dto = await ipcInvoke<VimModeDto>('get_vim_mode');
  return dto.enabled === true;
}

export async function setVimModeSetting(enabled: boolean): Promise<boolean> {
  const dto = await ipcInvoke<VimModeDto>('set_vim_mode', {
    request: { enabled }
  });
  return dto.enabled === true;
}
