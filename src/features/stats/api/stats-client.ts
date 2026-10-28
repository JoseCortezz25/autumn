import { ipcInvoke } from '@/shared/ipc/client';
import type { GetNoteStatsRequest, NoteStatsDto } from './stats.contracts';

/** Note totals and notes created per local day (deleted notes excluded). */
export function getNoteStats(
  request: GetNoteStatsRequest
): Promise<NoteStatsDto> {
  return ipcInvoke<NoteStatsDto>('get_note_stats', { request });
}
