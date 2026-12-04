import { describe, expect, it } from 'vitest';
import { SHORTCUT_IDS } from './app-shortcuts';
import type { ShortcutKeyEvent } from './app-shortcuts';
import {
  tabLayoutActionOf,
  tabLayoutActionOfKeyEvent
} from './tab-shortcut-actions';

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

describe('tabLayoutActionOfKeyEvent', () => {
  it('dispatches the matching tab action for each chord', () => {
    expect(
      tabLayoutActionOfKeyEvent(
        keyEvent('}', { metaKey: true, shiftKey: true }),
        MAC
      )
    ).toEqual({ type: 'activateAdjacentTab', offset: 1 });
    expect(
      tabLayoutActionOfKeyEvent(
        keyEvent('Tab', { ctrlKey: true, shiftKey: true }),
        MAC
      )
    ).toEqual({ type: 'activateAdjacentTab', offset: -1 });
    expect(
      tabLayoutActionOfKeyEvent(keyEvent('3', { metaKey: true }), MAC)
    ).toEqual({ type: 'activateIndex', index: 2 });
    expect(
      tabLayoutActionOfKeyEvent(keyEvent('9', { metaKey: true }), MAC)
    ).toEqual({ type: 'activateLastTab' });
    expect(
      tabLayoutActionOfKeyEvent(
        keyEvent('t', { metaKey: true, shiftKey: true }),
        MAC
      )
    ).toEqual({ type: 'reopenClosedTab' });
    expect(
      tabLayoutActionOfKeyEvent(
        keyEvent('ArrowRight', { metaKey: true, altKey: true }),
        MAC
      )
    ).toEqual({ type: 'focusPaneSide', side: 'end' });
    expect(
      tabLayoutActionOfKeyEvent(
        keyEvent('ArrowLeft', { metaKey: true, altKey: true, shiftKey: true }),
        MAC
      )
    ).toEqual({ type: 'moveActiveTabToSide', side: 'start' });
  });

  it('is ignored during IME composition', () => {
    expect(
      tabLayoutActionOfKeyEvent(
        keyEvent('}', { metaKey: true, shiftKey: true, isComposing: true }),
        MAC
      )
    ).toBeNull();
    expect(
      tabLayoutActionOfKeyEvent(
        keyEvent('ArrowLeft', {
          metaKey: true,
          altKey: true,
          isComposing: true
        }),
        MAC
      )
    ).toBeNull();
  });

  it('leaves other chords and shortcuts alone', () => {
    expect(
      tabLayoutActionOfKeyEvent(keyEvent('b', { metaKey: true }), MAC)
    ).toBeNull();
    expect(
      tabLayoutActionOfKeyEvent(keyEvent('n', { metaKey: true }), MAC)
    ).toBeNull();
    expect(tabLayoutActionOf(SHORTCUT_IDS.closeTab, 'w')).toBeNull();
  });
});
