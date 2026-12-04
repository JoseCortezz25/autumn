import { useEffect, useRef, useState } from 'react';
import type { UnlistenFn } from '@/shared/ipc/client';
import { hasErrorCode } from '@/shared/ipc/app-error';
import { ERROR_CODES } from '@/shared/ipc/contracts';
import { getMeetingDetail, onMeetingChanged } from '../api/meeting-client';
import type { MeetingDetailDto, MeetingDto } from '../api/meeting.contracts';
import { meetingNotesDrafts } from './use-meeting-notes';

/** What a meeting block knows about its meeting. */
export const MEETING_DETAIL_STATES = {
  loading: 'loading',
  ready: 'ready',
  /** No stored meeting has this id (deleted, or a marker typed by hand). */
  missing: 'missing',
  failed: 'failed'
} as const;

export type MeetingDetailState =
  (typeof MEETING_DETAIL_STATES)[keyof typeof MEETING_DETAIL_STATES];

export interface MeetingDetail {
  state: MeetingDetailState;
  detail: MeetingDetailDto | null;
  refresh: () => Promise<void>;
  /** Applies a meeting returned by a command (recording, rename, notes). */
  applyMeeting: (meeting: MeetingDto) => void;
}

/**
 * One meeting with its transcript segments, re-read whenever the meeting
 * changes (the floating popup and other blocks change it from elsewhere).
 */
export function useMeetingDetail(meetingId: string): MeetingDetail {
  const [detail, setDetail] = useState<MeetingDetailDto | null>(null);
  const [state, setState] = useState<MeetingDetailState>(
    MEETING_DETAIL_STATES.loading
  );
  const requestTokenRef = useRef(0);

  async function refresh(): Promise<void> {
    const token = ++requestTokenRef.current;
    try {
      // A notes save of this meeting in flight (another block, the other
      // pane) would answer after this read: read what it stores instead.
      const saving = meetingNotesDrafts.saving(meetingId);
      if (saving) {
        await saving;
      }
      const result = await getMeetingDetail(meetingId);
      if (token === requestTokenRef.current) {
        setDetail(result);
        setState(MEETING_DETAIL_STATES.ready);
      }
    } catch (error: unknown) {
      if (token !== requestTokenRef.current) {
        return;
      }
      if (hasErrorCode(error, ERROR_CODES.notFound)) {
        setDetail(null);
        setState(MEETING_DETAIL_STATES.missing);
      } else {
        // Keep what is shown; only a first load with nothing to show fails.
        setState(current =>
          current === MEETING_DETAIL_STATES.loading
            ? MEETING_DETAIL_STATES.failed
            : current
        );
      }
    }
  }

  useEffect(() => {
    setState(MEETING_DETAIL_STATES.loading);
    setDetail(null);
    void refresh();
  }, [meetingId]);

  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  });

  useEffect(() => {
    let isCancelled = false;
    let unlisten: UnlistenFn | null = null;
    onMeetingChanged(payload => {
      if (payload.meetingId === meetingId) {
        void refreshRef.current();
      }
    })
      .then(dispose => {
        if (isCancelled) {
          dispose();
        } else {
          unlisten = dispose;
        }
      })
      .catch(() => {
        // Without the event channel the block still works; it re-reads after its own commands.
      });
    return () => {
      isCancelled = true;
      unlisten?.();
    };
  }, [meetingId]);

  function applyMeeting(meeting: MeetingDto): void {
    requestTokenRef.current += 1;
    setDetail(current => (current ? { ...current, meeting } : current));
  }

  return { state, detail, refresh, applyMeeting };
}
