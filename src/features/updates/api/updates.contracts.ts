/** IPC contracts for application updates (mirrors Rust `features/updates/dto.rs`). */

export const UPDATE_PROGRESS_EVENT = 'update-download-progress';
export const MENU_CHECK_FOR_UPDATES_EVENT = 'menu-check-for-updates';

export interface UpdaterInfoDto {
  currentVersion: string;
  isConfigured: boolean;
}

export type UpdateCheckResultDto =
  | {
      status: 'not_configured';
      currentVersion: string;
    }
  | {
      status: 'up_to_date';
      currentVersion: string;
    }
  | {
      status: 'available';
      currentVersion: string;
      version: string;
      publishedAt: string | null;
      notes: string | null;
    };

export interface UpdateDownloadProgressDto {
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
}
