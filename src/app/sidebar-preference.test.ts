import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  SIDEBAR_COLLAPSED_STORAGE_KEY,
  SIDEBAR_WIDTH_STORAGE_KEY,
  clampSidebarWidth,
  maxSidebarWidthForViewport,
  parseSidebarCollapsed,
  parseSidebarWidth,
  readSidebarCollapsed,
  readSidebarWidth,
  writeSidebarCollapsed,
  writeSidebarWidth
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

describe('sidebar width preference', () => {
  it('computes viewport upper bounds without squeezing the main area', () => {
    expect(maxSidebarWidthForViewport(1180)).toBe(MAX_SIDEBAR_WIDTH);
    expect(maxSidebarWidthForViewport(820)).toBe(448);
    expect(maxSidebarWidthForViewport(620)).toBe(248);
    expect(maxSidebarWidthForViewport(400)).toBe(MIN_SIDEBAR_WIDTH);
    expect(maxSidebarWidthForViewport(0)).toBe(MAX_SIDEBAR_WIDTH);
    expect(maxSidebarWidthForViewport(Number.NaN)).toBe(MAX_SIDEBAR_WIDTH);
  });

  it('clamps and rounds sidebar widths', () => {
    expect(clampSidebarWidth(120)).toBe(MIN_SIDEBAR_WIDTH);
    expect(clampSidebarWidth(600)).toBe(MAX_SIDEBAR_WIDTH);
    expect(clampSidebarWidth(315.6)).toBe(316);
    expect(clampSidebarWidth(380, 248)).toBe(248);
    expect(clampSidebarWidth(Number.NaN)).toBe(DEFAULT_SIDEBAR_WIDTH);
  });

  it('parses stored widths safely', () => {
    expect(parseSidebarWidth(null)).toBe(DEFAULT_SIDEBAR_WIDTH);
    expect(parseSidebarWidth('')).toBe(DEFAULT_SIDEBAR_WIDTH);
    expect(parseSidebarWidth('   ')).toBe(DEFAULT_SIDEBAR_WIDTH);
    expect(parseSidebarWidth('wide')).toBe(DEFAULT_SIDEBAR_WIDTH);
    expect(parseSidebarWidth('150')).toBe(MIN_SIDEBAR_WIDTH);
    expect(parseSidebarWidth('700')).toBe(MAX_SIDEBAR_WIDTH);
    expect(parseSidebarWidth('340.4')).toBe(340);
  });

  it('round-trips width through storage and survives errors', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      }
    };
    writeSidebarWidth(storage, 360);
    expect(values.get(SIDEBAR_WIDTH_STORAGE_KEY)).toBe('360');
    expect(readSidebarWidth(storage)).toBe(360);

    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      }
    };
    expect(readSidebarWidth(throwing)).toBe(DEFAULT_SIDEBAR_WIDTH);
    expect(() => writeSidebarWidth(throwing, 360)).not.toThrow();
    expect(readSidebarWidth(null)).toBe(DEFAULT_SIDEBAR_WIDTH);
  });
});
