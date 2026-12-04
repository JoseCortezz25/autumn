import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState
} from 'react';
import { toAppError } from '@/shared/ipc/app-error';
import { ERROR_CODES } from '@/shared/ipc/contracts';
import type { UnlistenFn } from '@/shared/ipc/client';
import { getMeeting, onMeetingChanged } from '../api/meeting-client';
import type { MeetingDto } from '../api/meeting.contracts';
import { isSameMeeting } from '../model/meeting-popup';

export interface PopupMeeting {
  meeting: MeetingDto | null;
  /** Applies a meeting returned by a command, so the view does not wait for an event. */
  applyMeeting: (meeting: MeetingDto) => void;
  /** True once the meeting no longer exists. */
  isGone: boolean;
}

/**
 * The stored meeting the popup controls. No polling: it is read on load, on
 * every `meeting-changed` for this meeting (Rust sends it after any recording
 * command, from either window) and each time the popup is shown. A re-read
 * equal to the shown meeting keeps the same object, so nothing re-renders.
 */
export function usePopupMeeting(
  meetingId: string,
  isVisible: boolean
): PopupMeeting {
  const [meeting, setMeeting] = useState<MeetingDto | null>(null);
  const [isGone, setIsGone] = useState(false);
  // Bumped by every read and applied command: only the newest answer lands.
  const tokenRef = useRef(0);

  const keep = useCallback((next: MeetingDto) => {
    setMeeting(current => (isSameMeeting(current, next) ? current : next));
  }, []);

  const applyMeeting = useCallback(
    (next: MeetingDto) => {
      tokenRef.current += 1;
      keep(next);
    },
    [keep]
  );

  const read = useEffectEvent(async () => {
    const token = ++tokenRef.current;
    try {
      const next = await getMeeting(meetingId);
      if (token === tokenRef.current) {
        keep(next);
      }
    } catch (error: unknown) {
      if (
        token === tokenRef.current &&
        toAppError(error).code === ERROR_CODES.notFound
      ) {
        setIsGone(true);
      }
    }
  });

  useEffect(() => {
    let isCancelled = false;
    let unlisten: UnlistenFn | null = null;
    void read();
    onMeetingChanged(payload => {
      if (payload.meetingId === meetingId) {
        void read();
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
        // Without the event the popup still re-reads on every show and after its own commands.
      });
    return () => {
      isCancelled = true;
      unlisten?.();
    };
  }, [meetingId]);

  useEffect(() => {
    if (isVisible) {
      void read();
    }
  }, [isVisible]);

  return { meeting, applyMeeting, isGone };
}
