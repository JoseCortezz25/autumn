import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TRANSPARENCY_SETTING,
  TRANSPARENCY_INTENSITIES,
  TRANSPARENCY_INTENSITY_ORDER,
  isTransparencyIntensity,
  parseTransparencyIntensity
} from './transparency';

describe('DEFAULT_TRANSPARENCY_SETTING', () => {
  it('defaults to enabled with subtle intensity', () => {
    expect(DEFAULT_TRANSPARENCY_SETTING).toEqual({
      enabled: true,
      intensity: TRANSPARENCY_INTENSITIES.subtle
    });
  });

  it('orders intensities from subtle to strong', () => {
    expect(TRANSPARENCY_INTENSITY_ORDER).toEqual([
      'subtle',
      'balanced',
      'strong'
    ]);
  });
});

describe('isTransparencyIntensity', () => {
  it('accepts only the three supported intensity values', () => {
    expect(isTransparencyIntensity('subtle')).toBe(true);
    expect(isTransparencyIntensity('balanced')).toBe(true);
    expect(isTransparencyIntensity('strong')).toBe(true);
    expect(isTransparencyIntensity('SUBTLE')).toBe(false);
    expect(isTransparencyIntensity('medium')).toBe(false);
    expect(isTransparencyIntensity('')).toBe(false);
    expect(isTransparencyIntensity(null)).toBe(false);
    expect(isTransparencyIntensity(undefined)).toBe(false);
    expect(isTransparencyIntensity(42)).toBe(false);
  });
});

describe('parseTransparencyIntensity', () => {
  it('keeps valid intensity values', () => {
    expect(parseTransparencyIntensity('subtle')).toBe('subtle');
    expect(parseTransparencyIntensity('balanced')).toBe('balanced');
    expect(parseTransparencyIntensity('strong')).toBe('strong');
  });

  it('falls back to subtle for unknown values', () => {
    expect(parseTransparencyIntensity('opaque')).toBe('subtle');
    expect(parseTransparencyIntensity('STRONG')).toBe('subtle');
    expect(parseTransparencyIntensity(undefined)).toBe('subtle');
    expect(parseTransparencyIntensity(123)).toBe('subtle');
  });
});
