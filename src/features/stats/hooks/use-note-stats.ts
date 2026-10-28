import { useEffect, useRef, useState } from 'react';
import { getNoteStats } from '../api/stats-client';
import type { NoteStatsDto } from '../api/stats.contracts';
import { timezoneOffsetMinutes } from '../model/calendar-day';

export type NoteStatsStatus = 'loading' | 'ready' | 'error';

export interface NoteStatsSnapshot {
  stats: NoteStatsDto | null;
  status: NoteStatsStatus;
  /** Offset the counts were bucketed with; "today" must use the same one. */
  offsetMinutes: number;
  /** When the snapshot was requested (Unix ms). */
  requestedAtMs: number;
}

/**
 * Note statistics in the viewer's local days. `revision` changes whenever
 * notes or groups may have changed; responses for an older revision are
 * dropped.
 */
export function useNoteStats(revision: number): NoteStatsSnapshot {
  const [snapshot, setSnapshot] = useState<NoteStatsSnapshot>(() => ({
    stats: null,
    status: 'loading',
    offsetMinutes: timezoneOffsetMinutes(new Date()),
    requestedAtMs: Date.now()
  }));
  const tokenRef = useRef(0);

  useEffect(() => {
    const token = ++tokenRef.current;
    const requestedAt = new Date();
    const offsetMinutes = timezoneOffsetMinutes(requestedAt);
    getNoteStats({ tzOffsetMinutes: offsetMinutes })
      .then(stats => {
        if (token === tokenRef.current) {
          setSnapshot({
            stats,
            status: 'ready',
            offsetMinutes,
            requestedAtMs: requestedAt.getTime()
          });
        }
      })
      .catch(() => {
        if (token === tokenRef.current) {
          setSnapshot(current => ({ ...current, status: 'error' }));
        }
      });
    return () => {
      tokenRef.current += 1;
    };
  }, [revision]);

  return snapshot;
}
