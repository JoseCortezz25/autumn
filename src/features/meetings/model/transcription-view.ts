import {
  TRANSCRIPTION_STATES,
  type TranscriptionErrorCode,
  type TranscriptionStatusDto
} from '../api/transcription.contracts';
import { meetingMessages } from '../messages';

/** What the Transcript tab shows for the stored job. Pure: no IPC, no state. */
export type TranscriptionView =
  | { kind: 'idle' }
  | { kind: 'queued' }
  | { kind: 'preparing' }
  | {
      kind: 'downloading';
      percent: number;
      downloadedMegabytes: number | null;
      totalMegabytes: number | null;
      modelId: string | null;
    }
  | { kind: 'loading' }
  | { kind: 'transcribing'; percent: number }
  | { kind: 'done'; language: string | null; modelId: string | null }
  | { kind: 'failed'; errorCode: TranscriptionErrorCode | null }
  | { kind: 'cancelled' };

const BYTES_PER_MEGABYTE = 1024 * 1024;
const POLL_INTERVAL_MS = 500;

export const TRANSCRIPTION_POLL_INTERVAL_MS = POLL_INTERVAL_MS;

export function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)));
}

/** Whole megabytes, rounded to the nearest; `null` stays `null`. */
export function toMegabytes(bytes: number | null): number | null {
  return bytes === null ? null : Math.round(bytes / BYTES_PER_MEGABYTE);
}

/** Maps the stored status (or its absence) to the one view the tab renders. */
export function toTranscriptionView(
  status: TranscriptionStatusDto | null
): TranscriptionView {
  if (status === null) {
    return { kind: 'idle' };
  }
  switch (status.state) {
    case TRANSCRIPTION_STATES.queued:
      return { kind: 'queued' };
    case TRANSCRIPTION_STATES.preparingModel:
      return { kind: 'preparing' };
    case TRANSCRIPTION_STATES.downloadingModel:
      return {
        kind: 'downloading',
        percent: clampPercent(status.progress),
        downloadedMegabytes: toMegabytes(status.bytesDone),
        totalMegabytes: toMegabytes(status.bytesTotal),
        modelId: status.modelId
      };
    case TRANSCRIPTION_STATES.loadingModel:
      return { kind: 'loading' };
    case TRANSCRIPTION_STATES.transcribing:
      return { kind: 'transcribing', percent: clampPercent(status.progress) };
    case TRANSCRIPTION_STATES.done:
      return {
        kind: 'done',
        language: status.language,
        modelId: status.modelId
      };
    case TRANSCRIPTION_STATES.failed:
      return { kind: 'failed', errorCode: status.errorCode };
    case TRANSCRIPTION_STATES.cancelled:
      return { kind: 'cancelled' };
  }
}

/** True while the worker still owns or will own the job: the tab keeps polling. */
export function isTranscriptionPolling(
  status: TranscriptionStatusDto | null
): boolean {
  if (status === null) {
    return false;
  }
  return !(
    status.state === TRANSCRIPTION_STATES.done ||
    status.state === TRANSCRIPTION_STATES.failed ||
    status.state === TRANSCRIPTION_STATES.cancelled
  );
}

/** Start is offered when there is no transcript yet and no job is running; a finished job with no segments can be run again. */
export function canStartTranscription(
  view: TranscriptionView,
  hasSegments: boolean,
  isEnded: boolean
): boolean {
  if (!isEnded || hasSegments) {
    return false;
  }
  return (
    view.kind === 'idle' ||
    view.kind === 'failed' ||
    view.kind === 'cancelled' ||
    view.kind === 'done'
  );
}

/** Human name of a model id, or the generic name for an unknown id. */
export function modelDisplayName(modelId: string | null): string {
  if (modelId === null) {
    return meetingMessages.transcription.unknownModel;
  }
  const names: Record<string, string> = meetingMessages.transcription.models;
  return Object.keys(names).includes(modelId)
    ? names[modelId]
    : meetingMessages.transcription.unknownModel;
}

/** Copy for a failure code; unknown codes get the generic failure line. */
export function failureMessage(
  errorCode: TranscriptionErrorCode | null
): string {
  if (errorCode === null) {
    return meetingMessages.transcription.failed;
  }
  const messages: Record<string, string> = meetingMessages.transcription.errors;
  return messages[errorCode] ?? meetingMessages.transcription.failed;
}
