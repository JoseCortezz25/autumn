import { describe, expect, it } from 'vitest';
import {
  SIDEBAR_COLLAPSED_STORAGE_KEY,
  parseSidebarCollapsed,
  readSidebarCollapsed,
  writeSidebarCollapsed
} from './sidebar-preference';

describe('parseSidebarCollapsed', () => {
  it('is collapsed only for the exact stored flag', () => {
    expect(parseSidebarCollapsed('true')).toBe(true);
    expect(parseSidebarCollapsed('false')).toBe(false);
    expect(parseSidebarCollapsed(null)).toBe(false);
    expect(parseSidebarCollapsed('yes')).toBe(false);
  });
});

describe('sidebar storage', () => {
  it('round-trips through storage', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      }
    };
    writeSidebarCollapsed(storage, true);
    expect(values.get(SIDEBAR_COLLAPSED_STORAGE_KEY)).toBe('true');
    expect(readSidebarCollapsed(storage)).toBe(true);
    writeSidebarCollapsed(storage, false);
    expect(readSidebarCollapsed(storage)).toBe(false);
  });

  it('survives unavailable or throwing storage', () => {
    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      }
    };
    expect(readSidebarCollapsed(throwing)).toBe(false);
    expect(() => writeSidebarCollapsed(throwing, true)).not.toThrow();
    expect(readSidebarCollapsed(null)).toBe(false);
  });
});
