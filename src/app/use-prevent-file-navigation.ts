import { useEffect } from 'react';

function carriesFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes('Files') ?? false;
}

/**
 * With the native drop handler disabled (`dragDropEnabled: false`), a file
 * dropped outside an explicit drop zone would make the webview navigate to it.
 * Swallow those drops; drop zones handle their own events first.
 */
export function usePreventFileNavigation(): void {
  useEffect(() => {
    function handleDragOver(event: DragEvent) {
      if (!carriesFiles(event)) {
        return;
      }
      // Outside a drop zone (which already prevented the default), show "not allowed".
      if (!event.defaultPrevented && event.dataTransfer) {
        event.dataTransfer.dropEffect = 'none';
      }
      event.preventDefault();
    }
    function handleDrop(event: DragEvent) {
      if (carriesFiles(event)) {
        event.preventDefault();
      }
    }
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('drop', handleDrop);
    return () => {
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('drop', handleDrop);
    };
  }, []);
}
