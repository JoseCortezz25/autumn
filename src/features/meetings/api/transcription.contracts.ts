/** Wire contracts mirroring `src-tauri/src/features/transcription/dto.rs`. */

export const TRANSCRIPTION_STATES = {
  queued: 'queued',
  preparingModel: 'preparing_model',
  downloadingModel: 'downloading_model',
  loadingModel: 'loading_model',
  transcribing: 'transcribing',
  done: 'done',
  failed: 'failed',
  cancelled: 'cancelled'
} as const;

export type TranscriptionState =
  (typeof TRANSCRIPTION_STATES)[keyof typeof TRANSCRIPTION_STATES];

export const TRANSCRIPTION_ERROR_CODES = {
  modelUnavailable: 'model_unavailable',
  downloadFailed: 'download_failed',
  audioUnreadable: 'audio_unreadable',
  transcriptionFailed: 'transcription_failed',
  storageError: 'storage_error',
  cancelled: 'cancelled'
} as const;

export type TranscriptionErrorCode =
  (typeof TRANSCRIPTION_ERROR_CODES)[keyof typeof TRANSCRIPTION_ERROR_CODES];

export interface TranscriptionStatusDto {
  meetingId: string;
  state: TranscriptionState;
  /** 0..100, meaningful while downloading and transcribing. */
  progress: number;
  bytesDone: number;
  /** `null` when the download size is unknown or not downloading. */
  bytesTotal: number | null;
  modelId: string | null;
  /** Detected language code, set when done. */
  language: string | null;
  errorCode: TranscriptionErrorCode | null;
}
