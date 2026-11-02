import { useEffect, useRef, useState } from 'react';
import { getMeeting, updateMeetingTitle } from '../api/meeting-client';
import type { MeetingDetailDto } from '../api/meeting.contracts';

export interface Meeting {
  detail: MeetingDetailDto | null;
  isLoading: boolean;
  refresh: () => Promise<void>;
  rename: (title: string) => Promise<void>;
}

/** One meeting with its transcript segments. Renames use the loaded version as the guard. */
export function useMeeting(meetingId: string): Meeting {
  const [detail, setDetail] = useState<MeetingDetailDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const requestTokenRef = useRef(0);

  async function refresh(): Promise<void> {
    const token = ++requestTokenRef.current;
    const result = await getMeeting(meetingId);
    if (token === requestTokenRef.current) {
      setDetail(result);
      setIsLoading(false);
    }
  }

  useEffect(() => {
    setIsLoading(true);
    void refresh().catch(() => setIsLoading(false));
  }, [meetingId]);

  async function rename(title: string): Promise<void> {
    if (!detail) {
      return;
    }
    const meeting = await updateMeetingTitle(
      meetingId,
      detail.meeting.version,
      title
    );
    requestTokenRef.current += 1;
    setDetail({ ...detail, meeting });
  }

  return { detail, isLoading, refresh, rename };
}
