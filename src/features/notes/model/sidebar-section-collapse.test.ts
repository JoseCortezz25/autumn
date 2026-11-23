import { describe, expect, it } from 'vitest';
import {
  SIDEBAR_SECTION_STORAGE_KEYS,
  readSectionCollapsed,
  writeSectionCollapsed
} from './sidebar-section-collapse';

const { pinned, recent } = SIDEBAR_SECTION_STORAGE_KEYS;

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    }
  };
}

const throwingStorage = {
  getItem: (): string | null => {
    throw new Error('blocked');
  },
  setItem: (): void => {
    throw new Error('blocked');
  }
};

describe('sidebar section collapsed storage', () => {
  it('round-trips each section under its own key', () => {
    const storage = memoryStorage();
    writeSectionCollapsed(storage, recent, true);
    expect(storage.values.get('notacion.sidebar.recent-collapsed')).toBe(
      'true'
    );
    expect(readSectionCollapsed(storage, recent)).toBe(true);
    expect(readSectionCollapsed(storage, pinned)).toBe(false);
    writeSectionCollapsed(storage, pinned, true);
    writeSectionCollapsed(storage, recent, false);
    expect(readSectionCollapsed(storage, pinned)).toBe(true);
    expect(readSectionCollapsed(storage, recent)).toBe(false);
  });

  it('is expanded when storage is missing, throws or holds anything else', () => {
    expect(readSectionCollapsed(null, pinned)).toBe(false);
    expect(readSectionCollapsed(throwingStorage, pinned)).toBe(false);
    const odd = memoryStorage();
    odd.values.set(pinned, 'yes');
    expect(readSectionCollapsed(odd, pinned)).toBe(false);
    expect(() => writeSectionCollapsed(null, pinned, true)).not.toThrow();
    expect(() =>
      writeSectionCollapsed(throwingStorage, pinned, true)
    ).not.toThrow();
  });
});
