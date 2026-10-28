import { ipcInvoke } from '@/shared/ipc/client';
import { DEFAULT_THEME_MODE, isThemeMode } from '../model/theme-mode';
import type { ThemeMode } from '../model/theme-mode';
import type { ThemeDto } from './theme.contracts';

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
