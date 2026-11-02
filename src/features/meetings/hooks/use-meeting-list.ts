import { useEffect, useRef, useState } from 'react';
import {
  createMeeting,
  deleteMeeting,
  listMeetings
} from '../api/meeting-client';
import type { MeetingDto } from '../api/meeting.contracts';

export interface MeetingList {
  meetings: MeetingDto[];
  isLoading: boolean;
  refresh: () => Promise<void>;
  create: (title: string) => Promise<MeetingDto>;
  remove: (meetingId: string) => Promise<void>;
}

/** Meetings newest first, refreshed after each mutation. Errors reject to the caller. */
export function useMeetingList(): MeetingList {
  const [meetings, setMeetings] = useState<MeetingDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const requestTokenRef = useRef(0);

  async function refresh(): Promise<void> {
    const token = ++requestTokenRef.current;
    const result = await listMeetings();
    if (token === requestTokenRef.current) {
      setMeetings(result);
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void refresh().catch(() => setIsLoading(false));
  }, []);

  async function create(title: string): Promise<MeetingDto> {
    const meeting = await createMeeting(title);
    await refresh();
    return meeting;
  }

  async function remove(meetingId: string): Promise<void> {
    await deleteMeeting(meetingId);
    await refresh();
  }

  return { meetings, isLoading, refresh, create, remove };
}
