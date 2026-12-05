import { createRoot } from 'react-dom/client';
import { MeetingBlock } from './organisms/meeting-block';

/**
 * Mounts the meeting organism into a DOM node owned by an editor (a Tiptap
 * node view or a CodeMirror widget). Returns the unmount function, called
 * when the node or widget is destroyed.
 */
export function mountMeetingBlock(
  host: HTMLElement,
  meetingId: string
): () => void {
  const root = createRoot(host);
  root.render(<MeetingBlock meetingId={meetingId} />);
  return () => {
    // Unmounting during an editor DOM update would re-enter React rendering.
    queueMicrotask(() => root.unmount());
  };
}
