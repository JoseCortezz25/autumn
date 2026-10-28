import { ipcInvoke } from '@/shared/ipc/client';
import type { NoteGraphDto } from './graph.contracts';

/** Every note plus every distinct `[[link]]` between notes. */
export function getNoteGraph(): Promise<NoteGraphDto> {
  return ipcInvoke<NoteGraphDto>('get_note_graph');
}
