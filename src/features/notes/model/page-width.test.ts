import { describe, expect, it, vi } from 'vitest';
import { createPageWidthStore } from './page-width';

const STORAGE_KEY = 'autumn.full-width-notes';

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    }
  };
}

describe('page width preference', () => {
  it('defaults to normal and remembers full width independently per note', () => {
    const saved = storage();
    const store = createPageWidthStore(saved);
    expect(store.isFullWidth('a')).toBe(false);
    store.setFullWidth('a', true);
    expect(store.isFullWidth('a')).toBe(true);
    expect(store.isFullWidth('b')).toBe(false);
    expect(createPageWidthStore(saved).isFullWidth('a')).toBe(true);
    store.setFullWidth('a', false);
    expect(createPageWidthStore(saved).isFullWidth('a')).toBe(false);
  });

  it('notifies other views and works when storage is blocked', () => {
    const store = createPageWidthStore({
      getItem: () => {
        throw Error();
      },
      setItem: () => {
        throw Error();
      }
    });
    let calls = 0;
    const unsubscribe = store.subscribe(() => {
      calls += 1;
    });
    store.setFullWidth('a', true);
    expect(store.isFullWidth('a')).toBe(true);
    expect(calls).toBe(1);
    unsubscribe();
    store.setFullWidth('a', false);
    expect(calls).toBe(1);
  });

  it('ignores empty ids, stored or set', () => {
    const saved = storage();
    saved.setItem(STORAGE_KEY, JSON.stringify(['', 'a', 7, null]));
    const store = createPageWidthStore(saved);
    expect(store.isFullWidth('')).toBe(false);
    expect(store.isFullWidth('a')).toBe(true);
    const listener = vi.fn();
    store.subscribe(listener);
    store.setFullWidth('', true);
    store.toggle('');
    expect(store.isFullWidth('')).toBe(false);
    expect(listener).not.toHaveBeenCalled();
  });

  it('neither saves nor notifies when the width does not change', () => {
    const saved = storage();
    const setItem = vi.spyOn(saved, 'setItem');
    const store = createPageWidthStore(saved);
    const listener = vi.fn();
    store.subscribe(listener);
    store.setFullWidth('a', false);
    expect(setItem).not.toHaveBeenCalled();
    store.setFullWidth('a', true);
    store.setFullWidth('a', true);
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('toggles from the current value and remembers it', () => {
    const saved = storage();
    const store = createPageWidthStore(saved);
    store.toggle('a');
    expect(store.isFullWidth('a')).toBe(true);
    expect(createPageWidthStore(saved).isFullWidth('a')).toBe(true);
    store.toggle('a');
    expect(store.isFullWidth('a')).toBe(false);
    expect(createPageWidthStore(saved).isFullWidth('a')).toBe(false);
  });

  it('prunes deleted notes, saving and notifying only when one is removed', () => {
    const saved = storage();
    const store = createPageWidthStore(saved);
    store.setFullWidth('a', true);
    store.setFullWidth('b', true);
    const setItem = vi.spyOn(saved, 'setItem');
    const listener = vi.fn();
    store.subscribe(listener);
    store.prune(new Set(['a', 'b', 'c']));
    expect(setItem).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
    store.prune(new Set(['b']));
    expect(store.isFullWidth('a')).toBe(false);
    expect(store.isFullWidth('b')).toBe(true);
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(createPageWidthStore(saved).isFullWidth('a')).toBe(false);
  });
});
