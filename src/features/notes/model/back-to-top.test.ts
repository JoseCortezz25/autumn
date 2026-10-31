import { describe, expect, it } from 'vitest';
import {
  BACK_TO_TOP_MAX_DURATION,
  BACK_TO_TOP_MIN_DURATION,
  backToTopDuration,
  backToTopPosition,
  shouldShowBackToTop
} from './back-to-top';

describe('shouldShowBackToTop', () => {
  it('stays hidden near the top', () => {
    expect(shouldShowBackToTop(0, 800)).toBe(false);
    expect(shouldShowBackToTop(600, 800)).toBe(false);
  });

  it('shows past 600px on tall viewports', () => {
    expect(shouldShowBackToTop(601, 800)).toBe(true);
  });

  it('shows past 1.5 viewports on short ones', () => {
    expect(shouldShowBackToTop(301, 200)).toBe(true);
    expect(shouldShowBackToTop(300, 200)).toBe(false);
  });

  it('stays hidden without a measured viewport', () => {
    expect(shouldShowBackToTop(1000, 0)).toBe(false);
  });
});

describe('backToTopDuration', () => {
  it('grows with the distance within bounds', () => {
    expect(backToTopDuration(0)).toBe(BACK_TO_TOP_MIN_DURATION);
    expect(backToTopDuration(2000)).toBe(BACK_TO_TOP_MIN_DURATION + 100);
    expect(backToTopDuration(100_000)).toBe(BACK_TO_TOP_MAX_DURATION);
  });
});

describe('backToTopPosition', () => {
  it('starts at the origin and ends exactly at 0', () => {
    expect(backToTopPosition(1000, 0, 500)).toBe(1000);
    expect(backToTopPosition(1000, 500, 500)).toBe(0);
    expect(backToTopPosition(1000, 900, 500)).toBe(0);
  });

  it('moves monotonically towards the top', () => {
    const quarter = backToTopPosition(1000, 125, 500);
    const half = backToTopPosition(1000, 250, 500);
    expect(quarter).toBeLessThan(1000);
    expect(half).toBeLessThan(quarter);
    expect(half).toBeGreaterThan(0);
  });
});
