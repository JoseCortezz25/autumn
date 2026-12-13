import { useSyncExternalStore } from 'react';
import { pageWidthStore } from '../model/page-width';

export function usePageWidth(noteId: string) {
  const isFullWidth = useSyncExternalStore(
    pageWidthStore.subscribe,
    () => pageWidthStore.isFullWidth(noteId),
    () => false
  );
  return {
    isFullWidth,
    toggleFullWidth: () => pageWidthStore.setFullWidth(noteId, !isFullWidth)
  };
}
