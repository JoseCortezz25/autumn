import { ipcInvoke, ipcListen } from '@/shared/ipc/client';
import type { UnlistenFn } from '@/shared/ipc/client';
import {
  MENU_CHECK_FOR_UPDATES_EVENT,
  UPDATE_PROGRESS_EVENT
} from './updates.contracts';
import type {
  UpdateCheckResultDto,
  UpdateDownloadProgressDto,
  UpdaterInfoDto
} from './updates.contracts';

export function getUpdaterInfo(): Promise<UpdaterInfoDto> {
  return ipcInvoke<UpdaterInfoDto>('get_updater_info');
}

export function checkForUpdate(): Promise<UpdateCheckResultDto> {
  return ipcInvoke<UpdateCheckResultDto>('check_for_update');
}

export function installUpdate(): Promise<void> {
  return ipcInvoke<void>('install_update');
}

export function onUpdateDownloadProgress(
  handler: (payload: UpdateDownloadProgressDto) => void
): Promise<UnlistenFn> {
  return ipcListen<UpdateDownloadProgressDto>(UPDATE_PROGRESS_EVENT, handler);
}

export function onMenuCheckForUpdates(
  handler: () => void
): Promise<UnlistenFn> {
  return ipcListen<void>(MENU_CHECK_FOR_UPDATES_EVENT, () => handler());
}
