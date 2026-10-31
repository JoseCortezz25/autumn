import { useEffect, useRef } from 'react';
import { isMacPlatform, matchShortcut } from './app-shortcuts';
import type { ShortcutId } from './app-shortcuts';

/** Each handler receives the pressed `KeyboardEvent.key` (`switchTab` reads the digit). */
export type AppShortcutHandlers = Record<ShortcutId, (key: string) => void>;

/**
 * Global shortcuts from `APP_SHORTCUTS`. The listener runs in the capture
 * phase so focused widgets (the CodeMirror editor, the title input) can never
 * swallow it, and a matched chord is stopped there: it never reaches the
 * editor, so it cannot insert text or trigger WebKit's rich-text commands
 * (Cmd+B would otherwise ask the contenteditable for bold).
 */
export function useAppShortcuts(handlers: AppShortcutHandlers): void {
  const handlersRef = useRef(handlers);

  useEffect(() => {
    handlersRef.current = handlers;
  });

  useEffect(() => {
    const isMac = isMacPlatform();
    function handleKeyDown(event: KeyboardEvent) {
      const shortcutId = matchShortcut(event, isMac);
      if (!shortcutId) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      handlersRef.current[shortcutId](event.key);
    }
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () =>
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, []);
}
