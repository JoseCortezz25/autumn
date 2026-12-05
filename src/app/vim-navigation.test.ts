import { describe, expect, it } from 'vitest';
import { resolveVimNavigation } from './vim-navigation';
import type { VimNavigationContext, VimNavigationKey } from './vim-navigation';

const key = (
  key: string,
  modifiers: Partial<VimNavigationKey> = {}
): VimNavigationKey => ({
  key,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  shiftKey: false,
  isComposing: false,
  ...modifiers
});
const context: VimNavigationContext = {
  enabled: true,
  scope: 'editor-normal',
  pendingWindowCommand: false
};

describe('resolveVimNavigation', () => {
  it('leaves existing shortcuts untouched when disabled', () => {
    expect(
      resolveVimNavigation(key('w', { ctrlKey: true }), {
        ...context,
        enabled: false
      })
    ).toEqual({ consumed: false, pendingWindowCommand: false, action: null });
  });
  it('recognizes the window prefix and horizontal focus and split actions', () => {
    expect(resolveVimNavigation(key('w', { ctrlKey: true }), context)).toEqual({
      consumed: true,
      pendingWindowCommand: true,
      action: null
    });
    for (const [pressed, action] of [
      ['h', 'focus-left'],
      ['l', 'focus-right'],
      ['v', 'split-vertical']
    ] as const) {
      expect(
        resolveVimNavigation(key(pressed), {
          ...context,
          pendingWindowCommand: true
        })
      ).toEqual({ consumed: true, pendingWindowCommand: false, action });
    }
  });
  it('cancels a pending prefix with Escape and does not pass unknown suffixes through', () => {
    for (const pressed of ['Escape', 'x'])
      expect(
        resolveVimNavigation(key(pressed), {
          ...context,
          pendingWindowCommand: true
        })
      ).toEqual({ consumed: true, pendingWindowCommand: false, action: null });
  });
  it('navigates notes only when the sidebar owns focus', () => {
    const sidebar = { ...context, scope: 'sidebar' } as const;
    for (const [pressed, action] of [
      ['j', 'note-next'],
      ['k', 'note-previous'],
      ['Enter', 'note-open']
    ] as const)
      expect(resolveVimNavigation(key(pressed), sidebar)).toEqual({
        consumed: true,
        pendingWindowCommand: false,
        action
      });
    expect(resolveVimNavigation(key('j'), context).consumed).toBe(false);
  });
  it('never steals input, modifiers or IME composition', () => {
    for (const event of [
      key('j', { ctrlKey: true }),
      key('j', { altKey: true }),
      key('j', { metaKey: true }),
      key('j', { shiftKey: true }),
      key('j', { isComposing: true })
    ])
      expect(
        resolveVimNavigation(event, { ...context, scope: 'sidebar' }).consumed
      ).toBe(false);
    expect(
      resolveVimNavigation(key('w', { ctrlKey: true }), {
        ...context,
        scope: 'input'
      }).consumed
    ).toBe(false);
  });
});
