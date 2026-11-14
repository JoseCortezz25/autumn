import { useEffect, useRef } from 'react';
import { onCallMeetingCreated } from '../api/call-detection-client';
import type { CallMeetingDto } from '../api/call-detection.contracts';

/**
 * Main window: runs `handler` when "Record" on the call prompt created a
 * meeting. The latest handler is used; the subscription lives for the mount
 * and is cleaned up idempotently (also when unmounted before `listen` resolves).
 */
export function useCallMeetingCreated(
  handler: (callMeeting: CallMeetingDto) => void
): void {
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
  });

  useEffect(() => {
    let isActive = true;
    let unlisten: (() => void) | null = null;
    onCallMeetingCreated(payload => handlerRef.current(payload))
      .then(stop => {
        if (isActive) {
          unlisten = stop;
        } else {
          stop();
        }
      })
      .catch(() => undefined);
    return () => {
      isActive = false;
      unlisten?.();
    };
  }, []);
}
