import { ipcInvoke } from '@/shared/ipc/client';
import { DEFAULT_THEME_MODE, isThemeMode } from '../model/theme-mode';
import type { ThemeMode } from '../model/theme-mode';
import { parseEditorModeSetting } from '../model/editor-mode-setting';
import type { EditorModeSetting } from '../model/editor-mode-setting';
import {
  DEFAULT_TRANSPARENCY_SETTING,
  isTransparencyIntensity
} from '../model/transparency';
import type { TransparencySetting } from '../model/transparency';
import type {
  EditorModeDto,
  ThemeDto,
  TransparencyDto,
  VimModeDto
} from './theme.contracts';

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

function toTransparencySetting(dto: TransparencyDto): TransparencySetting {
  return {
    enabled: dto.enabled === true,
    intensity: isTransparencyIntensity(dto.intensity)
      ? dto.intensity
      : DEFAULT_TRANSPARENCY_SETTING.intensity
  };
}

export async function getTransparencySetting(): Promise<TransparencySetting> {
  return toTransparencySetting(
    await ipcInvoke<TransparencyDto>('get_transparency')
  );
}

export async function setTransparencySetting(
  setting: TransparencySetting
): Promise<TransparencySetting> {
  const dto = await ipcInvoke<TransparencyDto>('set_transparency', {
    request: { enabled: setting.enabled, intensity: setting.intensity }
  });
  return toTransparencySetting(dto);
}
