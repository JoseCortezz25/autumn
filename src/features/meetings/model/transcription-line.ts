import { meetingMessages } from '../messages';
import type { TranscriptionView } from './transcription-view';
import { failureMessage, modelDisplayName } from './transcription-view';

/**
 * The one line an ended meeting shows about its transcription, between its
 * row and its notes. Pure: it only words the stored job.
 *
 * - offer: no transcript yet; the line offers to make one.
 * - progress: a job runs; a label, a thin bar (indeterminate when `percent`
 *   is `null`) and Cancel.
 * - empty: the job finished and found no speech.
 * - error: the job failed.
 * - cancelled: the job was cancelled.
 */
export const TRANSCRIPTION_LINE_TONES = {
  offer: 'offer',
  progress: 'progress',
  empty: 'empty',
  error: 'error',
  cancelled: 'cancelled'
} as const;

export type TranscriptionLineTone =
  (typeof TRANSCRIPTION_LINE_TONES)[keyof typeof TRANSCRIPTION_LINE_TONES];

export const TRANSCRIPTION_LINE_ACTIONS = {
  start: 'start',
  retry: 'retry',
  cancel: 'cancel'
} as const;

export type TranscriptionLineAction =
  (typeof TRANSCRIPTION_LINE_ACTIONS)[keyof typeof TRANSCRIPTION_LINE_ACTIONS];

export interface TranscriptionLine {
  tone: TranscriptionLineTone;
  label: string;
  /** Secondary words after the label ("120 of 466 MB"), or `null`. */
  detail: string | null;
  /** 0..100 for a measurable step, `null` for one that is not. */
  percent: number | null;
  action: TranscriptionLineAction | null;
}

const copy = meetingMessages.transcription;

function progress(
  label: string,
  percent: number | null,
  detail: string | null = null
): TranscriptionLine {
  return {
    tone: TRANSCRIPTION_LINE_TONES.progress,
    label,
    detail,
    percent,
    action: TRANSCRIPTION_LINE_ACTIONS.cancel
  };
}

/**
 * The line for the job's view, or `null` when there is nothing to say: a
 * meeting not ended, or a transcript already there.
 */
export function transcriptionLineOf(
  view: TranscriptionView,
  canStart: boolean,
  hasTranscript: boolean
): TranscriptionLine | null {
  const retry = canStart ? TRANSCRIPTION_LINE_ACTIONS.retry : null;
  switch (view.kind) {
    case 'idle':
      return canStart
        ? {
            tone: TRANSCRIPTION_LINE_TONES.offer,
            label: copy.startHint,
            detail: null,
            percent: null,
            action: TRANSCRIPTION_LINE_ACTIONS.start
          }
        : null;
    case 'queued':
      return progress(copy.queued, null);
    case 'preparing':
      return progress(copy.preparing, null);
    case 'downloading':
      return progress(
        copy.downloading(modelDisplayName(view.modelId), view.percent),
        view.percent,
        view.totalMegabytes === null
          ? null
          : copy.downloadedOf(
              view.downloadedMegabytes ?? 0,
              view.totalMegabytes
            )
      );
    case 'loading':
      return progress(copy.loading, null);
    case 'transcribing':
      return progress(copy.transcribing(view.percent), view.percent);
    case 'done':
      return hasTranscript
        ? null
        : {
            tone: TRANSCRIPTION_LINE_TONES.empty,
            label: meetingMessages.transcript.noSpeech,
            detail: null,
            percent: null,
            action: retry
          };
    case 'failed':
      return {
        tone: TRANSCRIPTION_LINE_TONES.error,
        label: failureMessage(view.errorCode),
        detail: null,
        percent: null,
        action: retry
      };
    case 'cancelled':
      return {
        tone: TRANSCRIPTION_LINE_TONES.cancelled,
        label: copy.cancelled,
        detail: null,
        percent: null,
        action: retry
      };
  }
}

/**
 * The quiet credit under a transcript ("Small model, language en"), or
 * `null` while no finished job describes it.
 */
export function transcriptCreditOf(view: TranscriptionView): string | null {
  if (view.kind !== 'done') {
    return null;
  }
  return copy.credit(modelDisplayName(view.modelId), view.language);
}
