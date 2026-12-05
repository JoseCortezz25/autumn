import { useEffect, useRef } from 'react';
import { resolveVimNavigation } from './vim-navigation';
import type { VimNavigationAction } from './vim-navigation';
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
export function useAppShortcuts(
  handlers: AppShortcutHandlers,
  vim?: { enabled: boolean; onAction: (action: VimNavigationAction) => void }
): void {
  const vimRef = useRef(vim);
  vimRef.current = vim;
  const handlersRef = useRef(handlers);

  useEffect(() => {
    handlersRef.current = handlers;
  });

  useEffect(() => {
    const isMac = isMacPlatform();
    let pendingWindowCommand = false;
    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target instanceof Element ? event.target : null;
      const scope = target?.closest('.app-shell__sidebar .note-item__main')
        ? 'sidebar'
        : target?.closest('.cm-scroller.cm-vimMode')
          ? 'editor-normal'
          : 'other';
      const result = resolveVimNavigation(event, {
        enabled: vimRef.current?.enabled ?? false,
        scope,
        pendingWindowCommand
      });
      pendingWindowCommand = result.pendingWindowCommand;
      if (result.consumed) {
        event.preventDefault();
        event.stopPropagation();
        if (result.action) vimRef.current?.onAction(result.action);
        return;
      }
      // Vim owns editor keystrokes before the application's capture shortcuts.
      if (vimRef.current?.enabled && target?.closest('.cm-editor')) return;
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
