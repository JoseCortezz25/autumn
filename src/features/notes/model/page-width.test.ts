import { describe, expect, it } from 'vitest';
import { createPageWidthStore } from './page-width';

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
});
