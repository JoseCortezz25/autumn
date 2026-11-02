import { describe, expect, it } from 'vitest';
import {
  TRANSCRIPTION_ERROR_CODES,
  TRANSCRIPTION_STATES,
  type TranscriptionStatusDto
} from '../api/transcription.contracts';
import { meetingMessages } from '../messages';
import {
  canStartTranscription,
  failureMessage,
  isTranscriptionPolling,
  modelDisplayName,
  toMegabytes,
  toTranscriptionView,
  type TranscriptionView
} from './transcription-view';

function status(
  overrides: Partial<TranscriptionStatusDto> = {}
): TranscriptionStatusDto {
  return {
    meetingId: '8f1c2d3e-4a5b-4c6d-8e7f-900112233445',
    state: TRANSCRIPTION_STATES.queued,
    progress: 0,
    bytesDone: 0,
    bytesTotal: null,
    modelId: null,
    language: null,
    errorCode: null,
    ...overrides
  };
}

describe('toTranscriptionView', () => {
  it('shows idle when the meeting was never transcribed', () => {
    expect(toTranscriptionView(null)).toEqual({ kind: 'idle' });
  });

  it('maps each running state to its own view', () => {
    expect(
      toTranscriptionView(status({ state: TRANSCRIPTION_STATES.queued }))
    ).toEqual({ kind: 'queued' });
    expect(
      toTranscriptionView(
        status({ state: TRANSCRIPTION_STATES.preparingModel })
      )
    ).toEqual({ kind: 'preparing' });
    expect(
      toTranscriptionView(status({ state: TRANSCRIPTION_STATES.loadingModel }))
    ).toEqual({ kind: 'loading' });
    expect(
      toTranscriptionView(
        status({ state: TRANSCRIPTION_STATES.transcribing, progress: 42 })
      )
    ).toEqual({ kind: 'transcribing', percent: 42 });
  });

  it('carries the download progress, model and megabytes', () => {
    const view = toTranscriptionView(
      status({
        state: TRANSCRIPTION_STATES.downloadingModel,
        progress: 37,
        bytesDone: 52 * 1024 * 1024,
        bytesTotal: 147 * 1024 * 1024,
        modelId: 'base'
      })
    );
    expect(view).toEqual({
      kind: 'downloading',
      percent: 37,
      downloadedMegabytes: 52,
      totalMegabytes: 147,
      modelId: 'base'
    });
  });

  it('keeps the language and model of a finished job', () => {
    expect(
      toTranscriptionView(
        status({
          state: TRANSCRIPTION_STATES.done,
          progress: 100,
          language: 'es',
          modelId: 'small'
        })
      )
    ).toEqual({ kind: 'done', language: 'es', modelId: 'small' });
  });

  it('carries the failure code, and cancelled has no code', () => {
    expect(
      toTranscriptionView(
        status({
          state: TRANSCRIPTION_STATES.failed,
          errorCode: TRANSCRIPTION_ERROR_CODES.downloadFailed
        })
      )
    ).toEqual({ kind: 'failed', errorCode: 'download_failed' });
    expect(
      toTranscriptionView(status({ state: TRANSCRIPTION_STATES.cancelled }))
    ).toEqual({ kind: 'cancelled' });
  });

  it('clamps out-of-range progress from the worker', () => {
    expect(
      toTranscriptionView(
        status({ state: TRANSCRIPTION_STATES.transcribing, progress: 140 })
      )
    ).toEqual({ kind: 'transcribing', percent: 100 });
  });
});

describe('isTranscriptionPolling', () => {
  it('polls only while the job is not terminal', () => {
    expect(isTranscriptionPolling(null)).toBe(false);
    for (const state of [
      TRANSCRIPTION_STATES.queued,
      TRANSCRIPTION_STATES.preparingModel,
      TRANSCRIPTION_STATES.downloadingModel,
      TRANSCRIPTION_STATES.loadingModel,
      TRANSCRIPTION_STATES.transcribing
    ]) {
      expect(isTranscriptionPolling(status({ state }))).toBe(true);
    }
    for (const state of [
      TRANSCRIPTION_STATES.done,
      TRANSCRIPTION_STATES.failed,
      TRANSCRIPTION_STATES.cancelled
    ]) {
      expect(isTranscriptionPolling(status({ state }))).toBe(false);
    }
  });
});

describe('canStartTranscription', () => {
  const idle: TranscriptionView = { kind: 'idle' };

  it('offers start for an ended meeting without a transcript and no running job', () => {
    expect(canStartTranscription(idle, false, true)).toBe(true);
    expect(
      canStartTranscription({ kind: 'failed', errorCode: null }, false, true)
    ).toBe(true);
    expect(canStartTranscription({ kind: 'cancelled' }, false, true)).toBe(
      true
    );
    expect(canStartTranscription(idle, false, false)).toBe(false);
    expect(canStartTranscription(idle, true, true)).toBe(false);
    expect(canStartTranscription({ kind: 'queued' }, false, true)).toBe(false);
    // A finished transcript with no segments (no speech found) can run again.
    expect(
      canStartTranscription(
        { kind: 'done', language: 'en', modelId: 'base' },
        false,
        true
      )
    ).toBe(true);
    // A finished transcript with segments is kept.
    expect(
      canStartTranscription(
        { kind: 'done', language: 'en', modelId: 'base' },
        true,
        true
      )
    ).toBe(false);
  });
});

describe('labels', () => {
  it('names the model and falls back for unknown ids', () => {
    expect(modelDisplayName('large-v3-turbo')).toBe(
      meetingMessages.transcription.models['large-v3-turbo']
    );
    expect(modelDisplayName(null)).toBe(
      meetingMessages.transcription.unknownModel
    );
    expect(modelDisplayName('__proto__')).toBe(
      meetingMessages.transcription.unknownModel
    );
  });

  it('gives each failure code its own message', () => {
    expect(failureMessage('audio_unreadable')).toBe(
      meetingMessages.transcription.errors.audio_unreadable
    );
    expect(failureMessage(null)).toBe(meetingMessages.transcription.failed);
  });

  it('rounds byte counts to whole megabytes', () => {
    expect(toMegabytes(null)).toBeNull();
    expect(toMegabytes(1024 * 1024 * 1.4)).toBe(1);
    expect(toMegabytes(1024 * 1024 * 1.6)).toBe(2);
  });
});
