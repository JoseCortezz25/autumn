import { describe, expect, it } from 'vitest';
import { THEME_MODE_CYCLE, isThemeMode, nextThemeMode } from './theme-mode';

describe('isThemeMode', () => {
  it('accepts only the three supported modes', () => {
    expect(isThemeMode('light')).toBe(true);
    expect(isThemeMode('dark')).toBe(true);
    expect(isThemeMode('system')).toBe(true);
    expect(isThemeMode('sepia')).toBe(false);
    expect(isThemeMode(undefined)).toBe(false);
  });
});

describe('nextThemeMode', () => {
  it('cycles light → dark → system → light', () => {
    expect(nextThemeMode('light')).toBe('dark');
    expect(nextThemeMode('dark')).toBe('system');
    expect(nextThemeMode('system')).toBe('light');
  });

  it('visits every mode exactly once per full cycle', () => {
    const visited = new Set<string>();
    let mode = THEME_MODE_CYCLE[0] ?? 'light';
    for (let step = 0; step < THEME_MODE_CYCLE.length; step += 1) {
      visited.add(mode);
      mode = nextThemeMode(mode);
    }
    expect(visited.size).toBe(3);
    expect(mode).toBe(THEME_MODE_CYCLE[0]);
  });
});
