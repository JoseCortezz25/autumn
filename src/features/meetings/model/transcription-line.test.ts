import { describe, expect, it } from 'vitest';
import { meetingMessages } from '../messages';
import {
  TRANSCRIPTION_LINE_ACTIONS,
  TRANSCRIPTION_LINE_TONES,
  transcriptCreditOf,
  transcriptionLineOf
} from './transcription-line';

const copy = meetingMessages.transcription;

describe('transcriptionLineOf', () => {
  it('offers a transcription when none exists and one can start', () => {
    expect(transcriptionLineOf({ kind: 'idle' }, true, false)).toEqual({
      tone: TRANSCRIPTION_LINE_TONES.offer,
      label: copy.startHint,
      detail: null,
      percent: null,
      action: TRANSCRIPTION_LINE_ACTIONS.start
    });
  });

  it('says nothing while idle when nothing can start', () => {
    expect(transcriptionLineOf({ kind: 'idle' }, false, false)).toBeNull();
  });

  it('shows indeterminate progress with Cancel for steps without a measure', () => {
    for (const kind of ['queued', 'preparing', 'loading'] as const) {
      const line = transcriptionLineOf({ kind }, false, false);
      expect(line?.tone).toBe(TRANSCRIPTION_LINE_TONES.progress);
      expect(line?.percent).toBeNull();
      expect(line?.action).toBe(TRANSCRIPTION_LINE_ACTIONS.cancel);
    }
  });

  it('measures the model download, with its size when known', () => {
    expect(
      transcriptionLineOf(
        {
          kind: 'downloading',
          percent: 25,
          downloadedMegabytes: 120,
          totalMegabytes: 466,
          modelId: 'small'
        },
        false,
        false
      )
    ).toEqual({
      tone: TRANSCRIPTION_LINE_TONES.progress,
      label: copy.downloading('Small', 25),
      detail: copy.downloadedOf(120, 466),
      percent: 25,
      action: TRANSCRIPTION_LINE_ACTIONS.cancel
    });
    expect(
      transcriptionLineOf(
        {
          kind: 'downloading',
          percent: 0,
          downloadedMegabytes: null,
          totalMegabytes: null,
          modelId: null
        },
        false,
        false
      )?.detail
    ).toBeNull();
  });

  it('measures the transcription itself', () => {
    const line = transcriptionLineOf(
      { kind: 'transcribing', percent: 42 },
      false,
      false
    );
    expect(line?.label).toBe(copy.transcribing(42));
    expect(line?.percent).toBe(42);
  });

  it('says nothing once a transcript exists', () => {
    expect(
      transcriptionLineOf(
        { kind: 'done', language: 'en', modelId: 'small' },
        false,
        true
      )
    ).toBeNull();
  });

  it('says no speech was found after a job that produced nothing', () => {
    expect(
      transcriptionLineOf(
        { kind: 'done', language: null, modelId: 'small' },
        true,
        false
      )
    ).toEqual({
      tone: TRANSCRIPTION_LINE_TONES.empty,
      label: meetingMessages.transcript.noSpeech,
      detail: null,
      percent: null,
      action: TRANSCRIPTION_LINE_ACTIONS.retry
    });
  });

  it('words a failure and offers Retry only when a job can start', () => {
    const failed = { kind: 'failed', errorCode: 'audio_unreadable' } as const;
    expect(transcriptionLineOf(failed, true, false)).toEqual({
      tone: TRANSCRIPTION_LINE_TONES.error,
      label: copy.errors.audio_unreadable,
      detail: null,
      percent: null,
      action: TRANSCRIPTION_LINE_ACTIONS.retry
    });
    expect(transcriptionLineOf(failed, false, false)?.action).toBeNull();
  });

  it('says a cancelled job was cancelled', () => {
    const line = transcriptionLineOf({ kind: 'cancelled' }, true, false);
    expect(line?.tone).toBe(TRANSCRIPTION_LINE_TONES.cancelled);
    expect(line?.label).toBe(copy.cancelled);
    expect(line?.action).toBe(TRANSCRIPTION_LINE_ACTIONS.retry);
  });
});

describe('transcriptCreditOf', () => {
  it('credits the model and the language of a finished job', () => {
    expect(
      transcriptCreditOf({ kind: 'done', language: 'en', modelId: 'small' })
    ).toBe(copy.credit('Small', 'en'));
    expect(
      transcriptCreditOf({ kind: 'done', language: null, modelId: null })
    ).toBe(copy.credit(copy.unknownModel, null));
  });

  it('is null while no finished job describes the transcript', () => {
    expect(transcriptCreditOf({ kind: 'idle' })).toBeNull();
    expect(
      transcriptCreditOf({ kind: 'transcribing', percent: 10 })
    ).toBeNull();
  });
});
