import { describe, expect, it } from 'vitest';
import { shouldShowBackToTop } from './back-to-top';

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
