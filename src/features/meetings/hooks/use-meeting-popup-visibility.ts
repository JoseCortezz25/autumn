import { useEffect, useState } from 'react';
import type { UnlistenFn } from '@/shared/ipc/client';
import { onMeetingPopupVisibilityChanged } from '../api/meeting-window-client';

export interface MeetingPopupVisibility {
  /** Rust has the popup window on screen. */
  isVisible: boolean;
  /** The listener is registered, so Rust's next show reaches this page. */
  isListening: boolean;
}

/**
 * Whether Rust shows the popup window (it decides; see `meeting_popup::visibility`).
 * The popup reads the level and the stored meeting only while shown. If the
 * event channel cannot be opened the page acts as always shown, as it did
 * before Rust owned the visibility.
 */
export function useMeetingPopupVisibility(): MeetingPopupVisibility {
  const [isVisible, setIsVisible] = useState(false);
  const [isListening, setIsListening] = useState(false);

  useEffect(() => {
    let isCancelled = false;
    let unlisten: UnlistenFn | null = null;
    onMeetingPopupVisibilityChanged(payload => {
      setIsVisible(payload.isVisible);
    })
      .then(dispose => {
        if (isCancelled) {
          dispose();
          return;
        }
        unlisten = dispose;
        setIsListening(true);
      })
      .catch(() => {
        if (!isCancelled) {
          setIsVisible(true);
          setIsListening(true);
        }
      });
    return () => {
      isCancelled = true;
      unlisten?.();
    };
  }, []);

  return { isVisible, isListening };
}
