import { describe, expect, it } from 'vitest';
import {
  APP_SHORTCUTS,
  SHORTCUT_IDS,
  SHORTCUT_MODIFIERS,
  ariaKeyShortcuts,
  describeShortcuts,
  matchShortcut,
  shortcutKeyCaps,
  shortcutLabel,
  tabTargetOfKey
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

  it('declares each chord only once', () => {
    const chords = APP_SHORTCUTS.flatMap(shortcut =>
      shortcut.bindings.map(
        binding =>
          `${binding.modifier ?? SHORTCUT_MODIFIERS.primary}-${
            binding.alt ? 'alt-' : ''
          }${binding.shift ? 'shift-' : ''}${binding.key}`
      )
    );
    expect(new Set(chords).size).toBe(chords.length);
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
      shortcut.bindings.map(
        binding =>
          `${binding.modifier === SHORTCUT_MODIFIERS.control ? 'ctrl' : 'mod'}-${
            binding.alt ? 'alt-' : ''
          }${binding.shift ? 'shift-' : ''}${binding.key}`
      )
    );
    for (const shortcut of FORMATTING_SHORTCUTS) {
      expect(appChords).not.toContain(shortcut.key.toLowerCase());
    }
  });
});

describe('tab and reload shortcuts', () => {
  it('closes tabs and reloads with Cmd/Ctrl+W and R; Cmd/Ctrl+T is free', () => {
    // Tabs only hold notes (double-click opens one), so there is no "new tab".
    expect(matchShortcut(keyEvent('t', { metaKey: true }), MAC)).toBeNull();
    expect(matchShortcut(keyEvent('t', { ctrlKey: true }), OTHER)).toBeNull();
    expect(matchShortcut(keyEvent('w', { ctrlKey: true }), OTHER)).toBe(
      SHORTCUT_IDS.closeTab
    );
    expect(matchShortcut(keyEvent('r', { metaKey: true }), MAC)).toBe(
      SHORTCUT_IDS.reloadNotes
    );
    // Shift chords stay free.
    expect(
      matchShortcut(keyEvent('w', { metaKey: true, shiftKey: true }), MAC)
    ).toBeNull();
  });

  it('switches tabs with Cmd/Ctrl+1…9 but leaves Cmd+Alt+digit to headings', () => {
    for (let digit = 1; digit <= 9; digit += 1) {
      expect(
        matchShortcut(keyEvent(String(digit), { metaKey: true }), MAC)
      ).toBe(SHORTCUT_IDS.switchTab);
    }
    for (let digit = 1; digit <= 8; digit += 1) {
      expect(tabTargetOfKey(String(digit))).toEqual({
        kind: 'index',
        index: digit - 1
      });
    }
    // ⌘9 goes to the last tab, as in browsers; ⌘0 resets zoom, not a tab.
    expect(tabTargetOfKey('9')).toEqual({ kind: 'last' });
    expect(matchShortcut(keyEvent('0', { metaKey: true }), MAC)).toBe(
      SHORTCUT_IDS.resetZoom
    );
    expect(tabTargetOfKey('0')).toBeNull();
    expect(
      matchShortcut(keyEvent('2', { metaKey: true, altKey: true }), MAC)
    ).toBeNull();
  });

  it('describes the tab digits as one help row', () => {
    const [app] = describeShortcuts(MAC);
    expect(
      app.entries.find(entry => entry.id === SHORTCUT_IDS.switchTab)?.keys
    ).toEqual(['⌘1–9']);
    expect(
      app.entries.find(entry => entry.id === SHORTCUT_IDS.closeTab)?.keys
    ).toEqual(['⌘W']);
  });
});

describe('shortcutKeyCaps', () => {
  it('splits the primary binding into key caps per platform', () => {
    expect(shortcutKeyCaps(SHORTCUT_IDS.newNote, MAC)).toEqual(['⌘', 'N']);
    expect(shortcutKeyCaps(SHORTCUT_IDS.newNote, OTHER)).toEqual(['Ctrl', 'N']);
  });
});

describe('falling leaves (physical Control on every OS)', () => {
  it('matches Ctrl+L on macOS, Windows and Linux', () => {
    expect(matchShortcut(keyEvent('l', { ctrlKey: true }), MAC)).toBe(
      SHORTCUT_IDS.toggleLeaves
    );
    expect(matchShortcut(keyEvent('L', { ctrlKey: true }), MAC)).toBe(
      SHORTCUT_IDS.toggleLeaves
    );
    expect(matchShortcut(keyEvent('l', { ctrlKey: true }), OTHER)).toBe(
      SHORTCUT_IDS.toggleLeaves
    );
  });

  it('never matches Cmd+L, Ctrl+Cmd+L, Shift or Alt variants', () => {
    expect(matchShortcut(keyEvent('l', { metaKey: true }), MAC)).toBeNull();
    expect(
      matchShortcut(keyEvent('l', { metaKey: true, ctrlKey: true }), MAC)
    ).toBeNull();
    expect(
      matchShortcut(keyEvent('l', { ctrlKey: true, shiftKey: true }), MAC)
    ).toBeNull();
    expect(
      matchShortcut(keyEvent('l', { ctrlKey: true, altKey: true }), OTHER)
    ).toBeNull();
    expect(matchShortcut(keyEvent('l', { metaKey: true }), OTHER)).toBeNull();
  });

  it('keeps ⌘ for primary bindings on macOS (Ctrl+N is not New note)', () => {
    expect(matchShortcut(keyEvent('n', { ctrlKey: true }), MAC)).toBeNull();
  });

  it('is labelled Ctrl+L everywhere', () => {
    expect(shortcutLabel(SHORTCUT_IDS.toggleLeaves, MAC)).toBe('Ctrl+L');
    expect(shortcutLabel(SHORTCUT_IDS.toggleLeaves, OTHER)).toBe('Ctrl+L');
    expect(shortcutKeyCaps(SHORTCUT_IDS.toggleLeaves, MAC)).toEqual([
      'Ctrl',
      'L'
    ]);
    expect(ariaKeyShortcuts(SHORTCUT_IDS.toggleLeaves, MAC)).toBe('Control+L');
    expect(ariaKeyShortcuts(SHORTCUT_IDS.toggleLeaves, OTHER)).toBe(
      'Control+L'
    );
    for (const isMac of [MAC, OTHER]) {
      const [app] = describeShortcuts(isMac);
      expect(
        app.entries.find(entry => entry.id === SHORTCUT_IDS.toggleLeaves)?.keys
      ).toEqual(['Ctrl+L']);
    }
  });
});

describe('find in note and notes search', () => {
  it('finds in the note with Cmd/Ctrl+F', () => {
    expect(matchShortcut(keyEvent('f', { metaKey: true }), MAC)).toBe(
      SHORTCUT_IDS.findInNote
    );
    expect(matchShortcut(keyEvent('f', { ctrlKey: true }), OTHER)).toBe(
      SHORTCUT_IDS.findInNote
    );
    // Ctrl+F on macOS is a different chord (move forward in text fields).
    expect(matchShortcut(keyEvent('f', { ctrlKey: true }), MAC)).toBeNull();
    expect(
      matchShortcut(keyEvent('f', { metaKey: true, altKey: true }), MAC)
    ).toBeNull();
  });

  it('searches every note with Cmd/Ctrl+Shift+F', () => {
    // With Shift held, `KeyboardEvent.key` is the upper-case letter.
    expect(
      matchShortcut(keyEvent('F', { metaKey: true, shiftKey: true }), MAC)
    ).toBe(SHORTCUT_IDS.focusSearch);
    expect(
      matchShortcut(keyEvent('F', { ctrlKey: true, shiftKey: true }), OTHER)
    ).toBe(SHORTCUT_IDS.focusSearch);
    expect(
      matchShortcut(
        keyEvent('F', { metaKey: true, shiftKey: true, altKey: true }),
        MAC
      )
    ).toBeNull();
  });

  it('shows both chords in labels, key caps, aria and the help list', () => {
    expect(shortcutLabel(SHORTCUT_IDS.findInNote, MAC)).toBe('⌘F');
    expect(shortcutLabel(SHORTCUT_IDS.findInNote, OTHER)).toBe('Ctrl+F');
    expect(shortcutLabel(SHORTCUT_IDS.focusSearch, MAC)).toBe('⇧⌘F');
    expect(shortcutLabel(SHORTCUT_IDS.focusSearch, OTHER)).toBe('Ctrl+Shift+F');
    expect(shortcutKeyCaps(SHORTCUT_IDS.focusSearch, MAC)).toEqual([
      '⇧',
      '⌘',
      'F'
    ]);
    expect(shortcutKeyCaps(SHORTCUT_IDS.focusSearch, OTHER)).toEqual([
      'Ctrl',
      'Shift',
      'F'
    ]);
    expect(ariaKeyShortcuts(SHORTCUT_IDS.findInNote, MAC)).toBe('Meta+F');
    expect(ariaKeyShortcuts(SHORTCUT_IDS.focusSearch, MAC)).toBe(
      'Meta+Shift+F'
    );
    expect(ariaKeyShortcuts(SHORTCUT_IDS.focusSearch, OTHER)).toBe(
      'Control+Shift+F'
    );
    const [app] = describeShortcuts(MAC);
    const keysOf = (id: string) =>
      app.entries.find(entry => entry.id === id)?.keys;
    expect(keysOf(SHORTCUT_IDS.findInNote)).toEqual(['⌘F']);
    expect(keysOf(SHORTCUT_IDS.focusSearch)).toEqual(['⇧⌘F']);
    const [otherApp] = describeShortcuts(OTHER);
    expect(
      otherApp.entries.find(entry => entry.id === SHORTCUT_IDS.focusSearch)
        ?.keys
    ).toEqual(['Ctrl+Shift+F']);
  });
});

describe('tab and split navigation shortcuts', () => {
  it('cycles tabs with Cmd/Ctrl+Shift+] / [ and Ctrl+(Shift+)Tab', () => {
    expect(
      matchShortcut(keyEvent('}', { metaKey: true, shiftKey: true }), MAC)
    ).toBe(SHORTCUT_IDS.nextTab);
    expect(
      matchShortcut(keyEvent(']', { metaKey: true, shiftKey: true }), MAC)
    ).toBe(SHORTCUT_IDS.nextTab);
    expect(
      matchShortcut(keyEvent('{', { metaKey: true, shiftKey: true }), MAC)
    ).toBe(SHORTCUT_IDS.previousTab);
    expect(
      matchShortcut(keyEvent('{', { ctrlKey: true, shiftKey: true }), OTHER)
    ).toBe(SHORTCUT_IDS.previousTab);
    // Physical Control + Tab on every OS, also on macOS.
    for (const isMac of [MAC, OTHER]) {
      expect(matchShortcut(keyEvent('Tab', { ctrlKey: true }), isMac)).toBe(
        SHORTCUT_IDS.nextTab
      );
      expect(
        matchShortcut(keyEvent('Tab', { ctrlKey: true, shiftKey: true }), isMac)
      ).toBe(SHORTCUT_IDS.previousTab);
    }
  });

  it('leaves Cmd+] / Cmd+[ (indent) and plain Tab to the editors', () => {
    expect(matchShortcut(keyEvent(']', { metaKey: true }), MAC)).toBeNull();
    expect(matchShortcut(keyEvent('[', { metaKey: true }), MAC)).toBeNull();
    expect(matchShortcut(keyEvent('Tab'), MAC)).toBeNull();
    expect(matchShortcut(keyEvent('Tab', { shiftKey: true }), MAC)).toBeNull();
  });

  it('reopens a closed tab with Cmd/Ctrl+Shift+T', () => {
    expect(
      matchShortcut(keyEvent('T', { metaKey: true, shiftKey: true }), MAC)
    ).toBe(SHORTCUT_IDS.reopenClosedTab);
    expect(
      matchShortcut(keyEvent('t', { ctrlKey: true, shiftKey: true }), OTHER)
    ).toBe(SHORTCUT_IDS.reopenClosedTab);
  });

  it('moves focus with Cmd+Option+arrows and the tab with Shift added', () => {
    const arrow = (key: string, shiftKey = false) =>
      matchShortcut(
        keyEvent(key, { metaKey: true, altKey: true, shiftKey }),
        MAC
      );
    expect(arrow('ArrowLeft')).toBe(SHORTCUT_IDS.focusLeftPane);
    expect(arrow('ArrowRight')).toBe(SHORTCUT_IDS.focusRightPane);
    expect(arrow('ArrowLeft', true)).toBe(SHORTCUT_IDS.moveTabLeft);
    expect(arrow('ArrowRight', true)).toBe(SHORTCUT_IDS.moveTabRight);
    // Option is required: Cmd+arrow moves the caret to the line edge.
    expect(
      matchShortcut(keyEvent('ArrowLeft', { metaKey: true }), MAC)
    ).toBeNull();
    // Ctrl+Shift+arrow stays with CodeMirror (syntax selection on macOS).
    expect(
      matchShortcut(
        keyEvent('ArrowLeft', { ctrlKey: true, shiftKey: true }),
        MAC
      )
    ).toBeNull();
  });

  it('ignores every tab and split chord during IME composition', () => {
    for (const event of [
      keyEvent('}', { metaKey: true, shiftKey: true, isComposing: true }),
      keyEvent('Tab', { ctrlKey: true, isComposing: true }),
      keyEvent('t', { metaKey: true, shiftKey: true, isComposing: true }),
      keyEvent('ArrowLeft', { metaKey: true, altKey: true, isComposing: true })
    ]) {
      expect(matchShortcut(event, MAC)).toBeNull();
    }
  });

  it('shows Option in labels, help rows and aria-keyshortcuts', () => {
    expect(shortcutLabel(SHORTCUT_IDS.moveTabRight, MAC)).toBe('⌥⇧⌘→');
    expect(shortcutLabel(SHORTCUT_IDS.moveTabRight, OTHER)).toBe(
      'Ctrl+Alt+Shift+→'
    );
    expect(shortcutKeyCaps(SHORTCUT_IDS.focusLeftPane, MAC)).toEqual([
      '⌥',
      '⌘',
      '←'
    ]);
    expect(ariaKeyShortcuts(SHORTCUT_IDS.focusLeftPane, MAC)).toBe(
      'Meta+Alt+ArrowLeft'
    );
    const [app] = describeShortcuts(MAC);
    expect(
      app.entries.find(entry => entry.id === SHORTCUT_IDS.nextTab)?.keys
    ).toEqual(['⇧⌘]', 'Ctrl+Tab']);
    expect(ariaKeyShortcuts(SHORTCUT_IDS.previousTab, MAC)).toBe(
      'Meta+Shift+BracketLeft Control+Shift+Tab'
    );
  });

  it('matches zoom in (+, Shift++, =), zoom out (-, Shift+_), and reset zoom (0)', () => {
    expect(matchShortcut(keyEvent('+', { ctrlKey: true }), OTHER)).toBe(
      SHORTCUT_IDS.zoomIn
    );
    expect(
      matchShortcut(keyEvent('+', { ctrlKey: true, shiftKey: true }), OTHER)
    ).toBe(SHORTCUT_IDS.zoomIn);
    expect(matchShortcut(keyEvent('=', { ctrlKey: true }), OTHER)).toBe(
      SHORTCUT_IDS.zoomIn
    );
    expect(matchShortcut(keyEvent('+', { metaKey: true }), MAC)).toBe(
      SHORTCUT_IDS.zoomIn
    );
    expect(matchShortcut(keyEvent('=', { metaKey: true }), MAC)).toBe(
      SHORTCUT_IDS.zoomIn
    );
    expect(matchShortcut(keyEvent('-', { ctrlKey: true }), OTHER)).toBe(
      SHORTCUT_IDS.zoomOut
    );
    expect(
      matchShortcut(keyEvent('_', { ctrlKey: true, shiftKey: true }), OTHER)
    ).toBe(SHORTCUT_IDS.zoomOut);
    expect(matchShortcut(keyEvent('-', { metaKey: true }), MAC)).toBe(
      SHORTCUT_IDS.zoomOut
    );
    expect(matchShortcut(keyEvent('0', { ctrlKey: true }), OTHER)).toBe(
      SHORTCUT_IDS.resetZoom
    );
    expect(matchShortcut(keyEvent('0', { metaKey: true }), MAC)).toBe(
      SHORTCUT_IDS.resetZoom
    );

    const [app] = describeShortcuts(OTHER);
    expect(
      app.entries.find(entry => entry.id === SHORTCUT_IDS.zoomIn)?.keys
    ).toEqual(['Ctrl++']);
    expect(
      app.entries.find(entry => entry.id === SHORTCUT_IDS.zoomOut)?.keys
    ).toEqual(['Ctrl+-']);
    expect(
      app.entries.find(entry => entry.id === SHORTCUT_IDS.resetZoom)?.keys
    ).toEqual(['Ctrl+0']);
  });
});
