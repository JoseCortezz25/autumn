import { useState } from 'react';
import { deleteMeeting } from '../api/meeting-client';

export interface MeetingDeletion {
  isDeleting: boolean;
  /** Deletes the meeting; rejects with the command's error. */
  remove: () => Promise<void>;
}

/** Deleting one meeting (refused by Rust while it records or is paused). */
export function useMeetingDeletion(meetingId: string): MeetingDeletion {
  const [isDeleting, setIsDeleting] = useState(false);

  async function remove(): Promise<void> {
    setIsDeleting(true);
    try {
      await deleteMeeting(meetingId);
    } finally {
      setIsDeleting(false);
    }
  }

  return { isDeleting, remove };
}
