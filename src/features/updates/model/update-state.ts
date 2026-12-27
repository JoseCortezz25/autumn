export const UPDATE_STATUSES = {
  idle: 'idle',
  checking: 'checking',
  upToDate: 'up_to_date',
  available: 'available',
  downloading: 'downloading',
  notConfigured: 'not_configured',
  error: 'error'
} as const;

export type UpdateStatus =
  (typeof UPDATE_STATUSES)[keyof typeof UPDATE_STATUSES];

export interface AvailableUpdate {
  version: string;
  publishedAt: string | null;
  notes: string | null;
}

export interface UpdateDownloadProgress {
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
}
