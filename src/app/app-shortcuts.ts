import { sharedMessages } from '@/shared/i18n/messages';

/**
 * Single source of truth for the global keyboard shortcuts: the keydown
 * handler matches against this list and the Settings help renders it.
 *
 * Bindings match `KeyboardEvent.key` (the character the active layout
 * produces), never `KeyboardEvent.code` (the physical US-QWERTY position):
 * on a Spanish ISO keyboard the physical "Backslash" key types `ç`, and `\`
 * itself needs Option+º.
 */

export const SHORTCUT_IDS = {
  newNote: 'newNote',
  toggleEditorMode: 'toggleEditorMode',
  focusSearch: 'focusSearch',
  toggleSidebar: 'toggleSidebar',
  toggleGraph: 'toggleGraph',
  openSettings: 'openSettings'
} as const;

export type ShortcutId = (typeof SHORTCUT_IDS)[keyof typeof SHORTCUT_IDS];

export interface ShortcutBinding {
  /** Lower-case `KeyboardEvent.key` produced together with Cmd/Ctrl. */
  key: string;
  /** Key name shown to people (`B`, `\`, `,`). */
  displayKey: string;
  /** Key name for `aria-keyshortcuts` (`B`, `Backslash`, `Comma`). */
  ariaKey: string;
  /**
   * The character needs Option/AltGr on some layouts (`\` on Spanish ISO is
   * Option+º), so a held Alt key must not block the match.
   */
  allowsAlt?: boolean;
}

export interface ShortcutDefinition {
  id: ShortcutId;
  /** First binding is the primary one (tooltips); the rest are alternatives. */
  bindings: ReadonlyArray<ShortcutBinding>;
}

export const APP_SHORTCUTS: ReadonlyArray<ShortcutDefinition> = [
  {
    id: SHORTCUT_IDS.newNote,
    bindings: [{ key: 'n', displayKey: 'N', ariaKey: 'N' }]
  },
  {
    id: SHORTCUT_IDS.toggleEditorMode,
    bindings: [{ key: 'e', displayKey: 'E', ariaKey: 'E' }]
  },
  {
    id: SHORTCUT_IDS.focusSearch,
    bindings: [{ key: 'f', displayKey: 'F', ariaKey: 'F' }]
  },
  {
    id: SHORTCUT_IDS.toggleSidebar,
    // Cmd/Ctrl+B is reachable on every layout (VS Code convention); the
    // editor binds no Mod-b. Cmd/Ctrl+\ stays as the legacy alternative.
    bindings: [
      { key: 'b', displayKey: 'B', ariaKey: 'B' },
      { key: '\\', displayKey: '\\', ariaKey: 'Backslash', allowsAlt: true }
    ]
  },
  {
    id: SHORTCUT_IDS.toggleGraph,
    bindings: [{ key: 'g', displayKey: 'G', ariaKey: 'G' }]
  },
  {
    id: SHORTCUT_IDS.openSettings,
    bindings: [{ key: ',', displayKey: ',', ariaKey: 'Comma' }]
  }
];

/** The subset of `KeyboardEvent` the matcher reads (testable without a DOM). */
export interface ShortcutKeyEvent {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing: boolean;
}

export function isMacPlatform(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad/.test(navigator.userAgent)
  );
}

/** `⌘` on macOS, `Ctrl+` elsewhere. */
export function modifierLabel(isMac: boolean): string {
  return isMac ? '⌘' : 'Ctrl+';
}

function matchesBinding(
  event: ShortcutKeyEvent,
  binding: ShortcutBinding,
  isMac: boolean
): boolean {
  const hasPrimary = isMac ? event.metaKey : event.ctrlKey;
  // On macOS a held Control means a different chord (e.g. Ctrl+Cmd+…).
  const hasForeignModifier = isMac ? event.ctrlKey : event.metaKey;
  if (!hasPrimary || hasForeignModifier || event.shiftKey) {
    return false;
  }
  if (event.altKey && !binding.allowsAlt) {
    return false;
  }
  return event.key.toLowerCase() === binding.key;
}

/** The shortcut this keydown triggers, or `null`. */
export function matchShortcut(
  event: ShortcutKeyEvent,
  isMac: boolean,
  shortcuts: ReadonlyArray<ShortcutDefinition> = APP_SHORTCUTS
): ShortcutId | null {
  if (event.isComposing) {
    return null;
  }
  const match = shortcuts.find(shortcut =>
    shortcut.bindings.some(binding => matchesBinding(event, binding, isMac))
  );
  return match ? match.id : null;
}

function definitionOf(id: ShortcutId): ShortcutDefinition {
  const definition = APP_SHORTCUTS.find(shortcut => shortcut.id === id);
  if (!definition) {
    throw new Error(`Unknown shortcut: ${id}`);
  }
  return definition;
}

export function formatBinding(
  binding: ShortcutBinding,
  isMac: boolean
): string {
  return `${modifierLabel(isMac)}${binding.displayKey}`;
}

/** Primary binding as separate key caps (`['⌘', 'N']`, `['Ctrl', 'N']`). */
export function shortcutKeyCaps(id: ShortcutId, isMac: boolean): string[] {
  const [primary] = definitionOf(id).bindings;
  return primary
    ? [modifierLabel(isMac).replace(/\+$/, ''), primary.displayKey]
    : [];
}

/** Primary binding, formatted for tooltips (`⌘B`, `Ctrl+B`). */
export function shortcutLabel(id: ShortcutId, isMac: boolean): string {
  const [primary] = definitionOf(id).bindings;
  return primary ? formatBinding(primary, isMac) : '';
}

/** Every binding as an `aria-keyshortcuts` value (`Meta+B Meta+Backslash`). */
export function ariaKeyShortcuts(id: ShortcutId, isMac: boolean): string {
  const modifier = isMac ? 'Meta' : 'Control';
  return definitionOf(id)
    .bindings.map(binding => `${modifier}+${binding.ariaKey}`)
    .join(' ');
}

export interface ShortcutHelpEntry {
  id: ShortcutId;
  label: string;
  /** Formatted bindings, primary first. */
  keys: string[];
}

/** Rows for the Settings "Keyboard shortcuts" section. */
export function describeShortcuts(isMac: boolean): ShortcutHelpEntry[] {
  return APP_SHORTCUTS.map(shortcut => ({
    id: shortcut.id,
    label: sharedMessages.shortcuts.actions[shortcut.id],
    keys: shortcut.bindings.map(binding => formatBinding(binding, isMac))
  }));
}
