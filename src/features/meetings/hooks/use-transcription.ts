import { useEffect, useRef, useState } from 'react';
import { toAppError } from '@/shared/ipc/app-error';
import { ERROR_CODES } from '@/shared/ipc/contracts';
import {
  cancelTranscription,
  getTranscriptionStatus,
  startTranscription
} from '../api/transcription-client';
import type { TranscriptionStatusDto } from '../api/transcription.contracts';
import { TRANSCRIPTION_STATES } from '../api/transcription.contracts';
import {
  TRANSCRIPTION_POLL_INTERVAL_MS,
  isTranscriptionPolling,
  toTranscriptionView
} from '../model/transcription-view';
import type { TranscriptionView } from '../model/transcription-view';
import { meetingMessages } from '../messages';

export interface Transcription {
  view: TranscriptionView;
  /** A short message when a start or cancel request was refused. */
  actionError: string | null;
  start: () => void;
  cancel: () => void;
}

/**
 * The stored transcription of one ended meeting. Reads the status once, polls
 * about every 500 ms only while the job is not terminal, and calls `onFinished`
 * once when the job turns `done` so the transcript is read again.
 */
export function useTranscription(
  meetingId: string,
  isEnded: boolean,
  onFinished: () => void
): Transcription {
  const [status, setStatus] = useState<TranscriptionStatusDto | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const requestTokenRef = useRef(0);
  const statusRef = useRef<TranscriptionStatusDto | null>(null);
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;

  function receive(next: TranscriptionStatusDto | null, token: number): void {
    // Responses for a previous meeting, or from before a start/cancel, are dropped.
    if (token !== requestTokenRef.current) {
      return;
    }
    const wasDone = statusRef.current?.state === TRANSCRIPTION_STATES.done;
    statusRef.current = next;
    setStatus(next);
    if (!wasDone && next?.state === TRANSCRIPTION_STATES.done) {
      onFinishedRef.current();
    }
  }

  useEffect(() => {
    requestTokenRef.current += 1;
    statusRef.current = null;
    setStatus(null);
    if (!isEnded) {
      return;
    }
    const token = requestTokenRef.current;
    void getTranscriptionStatus(meetingId)
      .then(next => receive(next, token))
      .catch(() => undefined);
  }, [meetingId, isEnded]);

  const isPolling = isTranscriptionPolling(status);

  useEffect(() => {
    if (!isPolling) {
      return;
    }
    const token = requestTokenRef.current;
    const timer = setInterval(() => {
      void getTranscriptionStatus(meetingId)
        .then(next => receive(next, token))
        .catch(() => undefined);
    }, TRANSCRIPTION_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [meetingId, isPolling]);

  function applyCommandResult(next: TranscriptionStatusDto): void {
    requestTokenRef.current += 1;
    setActionError(null);
    const token = requestTokenRef.current;
    receive(next, token);
  }

  function start(): void {
    setActionError(null);
    void startTranscription(meetingId)
      .then(applyCommandResult)
      .catch(error => setActionError(userFacingTranscriptionError(error)));
  }

  function cancel(): void {
    setActionError(null);
    void cancelTranscription(meetingId)
      .then(applyCommandResult)
      .catch(error => setActionError(userFacingTranscriptionError(error)));
  }

  return {
    view: toTranscriptionView(status),
    actionError,
    start,
    cancel
  };
}

function userFacingTranscriptionError(error: unknown): string {
  const appError = toAppError(error);
  return appError.code === ERROR_CODES.validationFailed ||
    appError.code === ERROR_CODES.notFound
    ? appError.message
    : meetingMessages.transcription.actionFailed;
}
