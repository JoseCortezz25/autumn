import { useEffect, useRef } from 'react';

export interface AppShortcutHandlers {
  onNewNote: () => void;
  onToggleEditorMode: () => void;
  onFocusSearch: () => void;
  onToggleSidebar: () => void;
  onOpenSettings: () => void;
  onToggleGraph: () => void;
}

export function isMacPlatform(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad/.test(navigator.userAgent)
  );
}

/**
 * Global shortcuts: Cmd/Ctrl+N new note, Cmd/Ctrl+E edit/view, Cmd/Ctrl+F
 * search, Cmd/Ctrl+\ sidebar, Cmd/Ctrl+, settings, Cmd/Ctrl+G graph.
 */
export function useAppShortcuts(handlers: AppShortcutHandlers): void {
  const handlersRef = useRef(handlers);

  useEffect(() => {
    handlersRef.current = handlers;
  });

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const hasModifier = isMacPlatform() ? event.metaKey : event.ctrlKey;
      if (!hasModifier || event.altKey || event.shiftKey || event.isComposing) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === 'n') {
        event.preventDefault();
        handlersRef.current.onNewNote();
      } else if (key === 'e') {
        event.preventDefault();
        handlersRef.current.onToggleEditorMode();
      } else if (key === 'f') {
        event.preventDefault();
        handlersRef.current.onFocusSearch();
      } else if (key === '\\' || event.code === 'Backslash') {
        event.preventDefault();
        handlersRef.current.onToggleSidebar();
      } else if (key === 'g') {
        event.preventDefault();
        handlersRef.current.onToggleGraph();
      } else if (key === ',') {
        event.preventDefault();
        handlersRef.current.onOpenSettings();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);
}
