import { createRoot } from 'react-dom/client';
import { DatabaseBlock } from './organisms/database-block';

export interface DatabaseBlockHostOptions {
  onOpenNote: (noteId: string) => void;
}

/**
 * Mounts the database organism into a DOM node owned by a CodeMirror widget.
 * Returns the unmount function, called when the widget is destroyed.
 */
export function mountDatabaseBlock(
  host: HTMLElement,
  databaseId: string,
  options: DatabaseBlockHostOptions
): () => void {
  const root = createRoot(host);
  root.render(
    <DatabaseBlock databaseId={databaseId} onOpenNote={options.onOpenNote} />
  );
  return () => {
    // Unmounting during a CodeMirror DOM update would re-enter React rendering.
    queueMicrotask(() => root.unmount());
  };
}
