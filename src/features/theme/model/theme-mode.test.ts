import { describe, expect, it } from 'vitest';
import { isThemeMode } from './theme-mode';

describe('isThemeMode', () => {
  it('accepts only the three supported modes', () => {
    expect(isThemeMode('light')).toBe(true);
    expect(isThemeMode('dark')).toBe(true);
    expect(isThemeMode('system')).toBe(true);
    expect(isThemeMode('sepia')).toBe(false);
    expect(isThemeMode(undefined)).toBe(false);
  });
});
