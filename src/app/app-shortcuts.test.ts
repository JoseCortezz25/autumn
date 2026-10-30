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
import { FORMATTING_SHORTCUTS } from '@/features/notes/editor/formatting-shortcuts';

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
  it('toggles the sidebar with Cmd+S on macOS and Ctrl+S elsewhere', () => {
    expect(matchShortcut(keyEvent('s', { metaKey: true }), MAC)).toBe(
      SHORTCUT_IDS.toggleSidebar
    );
    expect(matchShortcut(keyEvent('S', { metaKey: true }), MAC)).toBe(
      SHORTCUT_IDS.toggleSidebar
    );
    expect(matchShortcut(keyEvent('s', { ctrlKey: true }), OTHER)).toBe(
      SHORTCUT_IDS.toggleSidebar
    );
    expect(matchShortcut(keyEvent('s', { ctrlKey: true }), MAC)).toBeNull();
  });

  it('leaves Cmd+B to the editor (bold)', () => {
    expect(matchShortcut(keyEvent('b', { metaKey: true }), MAC)).toBeNull();
    expect(matchShortcut(keyEvent('b', { ctrlKey: true }), OTHER)).toBeNull();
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
      matchShortcut(keyEvent('s', { metaKey: true, altKey: true }), MAC)
    ).toBeNull();
    expect(
      matchShortcut(keyEvent('s', { metaKey: true, shiftKey: true }), MAC)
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

  it('goes Home with Cmd/Ctrl+D and never with Cmd+H (hides the app)', () => {
    expect(matchShortcut(keyEvent('d', { metaKey: true }), MAC)).toBe(
      SHORTCUT_IDS.goHome
    );
    expect(matchShortcut(keyEvent('d', { ctrlKey: true }), OTHER)).toBe(
      SHORTCUT_IDS.goHome
    );
    expect(matchShortcut(keyEvent('h', { metaKey: true }), MAC)).toBeNull();
    // Cmd+Shift+H stays the editor highlight.
    expect(
      matchShortcut(keyEvent('h', { metaKey: true, shiftKey: true }), MAC)
    ).toBeNull();
  });

  it('opens the command palette with Cmd/Ctrl+P, leaving Cmd+K to links', () => {
    expect(matchShortcut(keyEvent('p', { metaKey: true }), MAC)).toBe(
      SHORTCUT_IDS.commandPalette
    );
    expect(matchShortcut(keyEvent('P', { ctrlKey: true }), OTHER)).toBe(
      SHORTCUT_IDS.commandPalette
    );
    expect(matchShortcut(keyEvent('k', { metaKey: true }), MAC)).toBeNull();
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
    expect(shortcutLabel(SHORTCUT_IDS.toggleSidebar, MAC)).toBe('⌘S');
    expect(shortcutLabel(SHORTCUT_IDS.toggleSidebar, OTHER)).toBe('Ctrl+S');
  });

  it('lists every binding for aria-keyshortcuts', () => {
    expect(ariaKeyShortcuts(SHORTCUT_IDS.toggleSidebar, MAC)).toBe(
      'Meta+S Meta+Backslash'
    );
    expect(ariaKeyShortcuts(SHORTCUT_IDS.openSettings, OTHER)).toBe(
      'Control+Comma'
    );
  });

  it('describes app and formatting shortcuts, grouped, with copy', () => {
    const [app, formatting] = describeShortcuts(MAC);
    expect(app.entries.map(entry => entry.id)).toEqual(
      APP_SHORTCUTS.map(shortcut => shortcut.id)
    );
    expect(
      app.entries.find(entry => entry.id === SHORTCUT_IDS.toggleSidebar)?.keys
    ).toEqual(['⌘S', '⌘\\']);
    expect(formatting.entries.map(entry => entry.id)).toEqual(
      FORMATTING_SHORTCUTS.map(shortcut => shortcut.id)
    );
    for (const group of [app, formatting]) {
      expect(group.title.length).toBeGreaterThan(0);
      expect(group.entries.every(entry => entry.label.length > 0)).toBe(true);
    }
    const keysOf = (id: string) =>
      formatting.entries.find(entry => entry.id === id)?.keys;
    expect(keysOf('bold')).toEqual(['⌘B']);
    expect(keysOf('strike')).toEqual(['⇧⌘X']);
    expect(keysOf('highlight')).toEqual(['⇧⌘H']);
    expect(keysOf('heading2')).toEqual(['⌥⌘2']);
    expect(keysOf('quote')).toEqual(['⇧⌘.']);
    const other = describeShortcuts(OTHER)[1].entries;
    expect(other.find(entry => entry.id === 'orderedList')?.keys).toEqual([
      'Ctrl+Shift+7'
    ]);
    expect(other.find(entry => entry.id === 'highlight')?.keys).toEqual([
      'Ctrl+Shift+H'
    ]);
  });

  it('never gives an app shortcut the same chord as a formatting one', () => {
    const appChords = APP_SHORTCUTS.flatMap(shortcut =>
      shortcut.bindings.map(binding => `mod-${binding.key}`)
    );
    for (const shortcut of FORMATTING_SHORTCUTS) {
      expect(appChords).not.toContain(shortcut.key.toLowerCase());
    }
  });
});

describe('shortcutKeyCaps', () => {
  it('splits the primary binding into key caps per platform', () => {
    expect(shortcutKeyCaps(SHORTCUT_IDS.newNote, MAC)).toEqual(['⌘', 'N']);
    expect(shortcutKeyCaps(SHORTCUT_IDS.newNote, OTHER)).toEqual(['Ctrl', 'N']);
  });
});
