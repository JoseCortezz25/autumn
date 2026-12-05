/** Keystrokes that the application-level Vim navigator needs to inspect. */
export interface VimNavigationKey {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  isComposing: boolean;
}

/** Only the sidebar and a Vim editor in Normal mode opt in to navigation. */
export interface VimNavigationContext {
  enabled: boolean;
  scope: 'sidebar' | 'editor-normal' | 'input' | 'other';
  pendingWindowCommand: boolean;
}

export type VimNavigationAction =
  | 'focus-left'
  | 'focus-right'
  | 'split-vertical'
  | 'note-next'
  | 'note-previous'
  | 'note-open';

export interface VimNavigationResult {
  consumed: boolean;
  pendingWindowCommand: boolean;
  action: VimNavigationAction | null;
}

/** Resolve one key without touching focus or the layout. The caller executes the
 * returned action against the current layout, including split eligibility. */
export function resolveVimNavigation(
  event: VimNavigationKey,
  context: VimNavigationContext
): VimNavigationResult {
  const ignored: VimNavigationResult = {
    consumed: false,
    pendingWindowCommand: false,
    action: null
  };
  if (
    !context.enabled ||
    event.isComposing ||
    context.scope === 'input' ||
    context.scope === 'other'
  ) {
    return ignored;
  }

  if (context.pendingWindowCommand) {
    const action =
      !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey
        ? event.key === 'h'
          ? 'focus-left'
          : event.key === 'l'
            ? 'focus-right'
            : event.key === 'v'
              ? 'split-vertical'
              : null
        : null;
    return { consumed: true, pendingWindowCommand: false, action };
  }

  if (
    event.ctrlKey &&
    !event.altKey &&
    !event.metaKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === 'w'
  ) {
    return { consumed: true, pendingWindowCommand: true, action: null };
  }

  if (
    context.scope !== 'sidebar' ||
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    event.shiftKey
  ) {
    return ignored;
  }
  const action =
    event.key === 'j'
      ? 'note-next'
      : event.key === 'k'
        ? 'note-previous'
        : event.key === 'Enter'
          ? 'note-open'
          : null;
  return { consumed: action !== null, pendingWindowCommand: false, action };
}
