import { describe, expect, it } from 'vitest';
import {
  APP_SHORTCUTS,
  SHORTCUT_IDS,
  ariaKeyShortcuts,
  describeShortcuts,
  matchShortcut,
  shortcutKeyCaps,
  shortcutLabel
} from './app-shortcuts';
import type { ShortcutKeyEvent } from './app-shortcuts';

function keyEvent(
  key: string,
  modifiers: Partial<Omit<ShortcutKeyEvent, 'key'>> = {}
): ShortcutKeyEvent {
  return {
    key,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    ...modifiers
  };
}

const MAC = true;
const OTHER = false;

describe('matchShortcut', () => {
  it('toggles the sidebar with Cmd+B on macOS and Ctrl+B elsewhere', () => {
    expect(matchShortcut(keyEvent('b', { metaKey: true }), MAC)).toBe(
      SHORTCUT_IDS.toggleSidebar
    );
    expect(matchShortcut(keyEvent('B', { metaKey: true }), MAC)).toBe(
      SHORTCUT_IDS.toggleSidebar
    );
    expect(matchShortcut(keyEvent('b', { ctrlKey: true }), OTHER)).toBe(
      SHORTCUT_IDS.toggleSidebar
    );
    expect(matchShortcut(keyEvent('b', { ctrlKey: true }), MAC)).toBeNull();
  });

  it('keeps Cmd+\\ even when the layout needs Option for the backslash', () => {
    expect(matchShortcut(keyEvent('\\', { metaKey: true }), MAC)).toBe(
      SHORTCUT_IDS.toggleSidebar
    );
    // Spanish ISO: `\` is Option+º.
    expect(
      matchShortcut(keyEvent('\\', { metaKey: true, altKey: true }), MAC)
    ).toBe(SHORTCUT_IDS.toggleSidebar);
    // Windows AltGr reports Ctrl+Alt.
    expect(
      matchShortcut(keyEvent('\\', { ctrlKey: true, altKey: true }), OTHER)
    ).toBe(SHORTCUT_IDS.toggleSidebar);
  });

  it('matches the produced character, not the physical key', () => {
    // Spanish ISO: the US "Backslash" position types `ç`.
    expect(matchShortcut(keyEvent('ç', { metaKey: true }), MAC)).toBeNull();
  });

  it('ignores Alt on letter shortcuts, Shift, and IME composition', () => {
    expect(
      matchShortcut(keyEvent('b', { metaKey: true, altKey: true }), MAC)
    ).toBeNull();
    expect(
      matchShortcut(keyEvent('b', { metaKey: true, shiftKey: true }), MAC)
    ).toBeNull();
    expect(
      matchShortcut(keyEvent('n', { metaKey: true, isComposing: true }), MAC)
    ).toBeNull();
    expect(matchShortcut(keyEvent('n'), MAC)).toBeNull();
  });

  it('matches every declared shortcut', () => {
    expect(matchShortcut(keyEvent('n', { metaKey: true }), MAC)).toBe(
      SHORTCUT_IDS.newNote
    );
    expect(matchShortcut(keyEvent(',', { ctrlKey: true }), OTHER)).toBe(
      SHORTCUT_IDS.openSettings
    );
    expect(matchShortcut(keyEvent('g', { ctrlKey: true }), OTHER)).toBe(
      SHORTCUT_IDS.toggleGraph
    );
  });

  it('declares each key only once', () => {
    const keys = APP_SHORTCUTS.flatMap(shortcut =>
      shortcut.bindings.map(binding => binding.key)
    );
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('shortcut labels', () => {
  it('formats the primary binding per platform', () => {
    expect(shortcutLabel(SHORTCUT_IDS.toggleSidebar, MAC)).toBe('⌘B');
    expect(shortcutLabel(SHORTCUT_IDS.toggleSidebar, OTHER)).toBe('Ctrl+B');
  });

  it('lists every binding for aria-keyshortcuts', () => {
    expect(ariaKeyShortcuts(SHORTCUT_IDS.toggleSidebar, MAC)).toBe(
      'Meta+B Meta+Backslash'
    );
    expect(ariaKeyShortcuts(SHORTCUT_IDS.openSettings, OTHER)).toBe(
      'Control+Comma'
    );
  });

  it('describes all shortcuts for the help with copy', () => {
    const help = describeShortcuts(MAC);
    expect(help.map(entry => entry.id)).toEqual(
      APP_SHORTCUTS.map(shortcut => shortcut.id)
    );
    expect(help.every(entry => entry.label.length > 0)).toBe(true);
    expect(
      help.find(entry => entry.id === SHORTCUT_IDS.toggleSidebar)?.keys
    ).toEqual(['⌘B', '⌘\\']);
  });
});

describe('shortcutKeyCaps', () => {
  it('splits the primary binding into key caps per platform', () => {
    expect(shortcutKeyCaps(SHORTCUT_IDS.newNote, MAC)).toEqual(['⌘', 'N']);
    expect(shortcutKeyCaps(SHORTCUT_IDS.newNote, OTHER)).toEqual(['Ctrl', 'N']);
  });
});
