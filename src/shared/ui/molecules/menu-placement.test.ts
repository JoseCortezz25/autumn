import { describe, expect, it } from 'vitest';
import { VIEWPORT_GUTTER, placeMenu, placeSubmenu } from './menu-placement';

const viewport = { width: 1000, height: 700 };

describe('placeMenu', () => {
  const menu = { width: 200, height: 150 };

  it('opens under the anchor with the left edges aligned', () => {
    expect(
      placeMenu(
        { top: 100, bottom: 120, left: 300, right: 320 },
        menu,
        viewport
      )
    ).toEqual({ top: 124, left: 300 });
  });

  it('opens above the anchor when it does not fit below', () => {
    expect(
      placeMenu(
        { top: 600, bottom: 620, left: 300, right: 320 },
        menu,
        viewport
      )
    ).toEqual({ top: 446, left: 300 });
  });

  it('shifts left to stay inside the viewport', () => {
    expect(
      placeMenu(
        { top: 100, bottom: 120, left: 900, right: 920 },
        menu,
        viewport
      )
    ).toEqual({ top: 124, left: 1000 - 200 - VIEWPORT_GUTTER });
  });
});

describe('placeSubmenu', () => {
  const panel = { left: 300, right: 500 };
  const submenu = { width: 190, height: 120 };

  it('opens right of the panel, its first item level with the row', () => {
    expect(placeSubmenu({ top: 200 }, panel, submenu, viewport)).toEqual({
      top: 195,
      left: 504
    });
  });

  it('flips to the left of the panel when the right side overflows', () => {
    expect(
      placeSubmenu({ top: 200 }, { left: 600, right: 900 }, submenu, viewport)
    ).toEqual({ top: 195, left: 600 - 4 - 190 });
  });

  it('stays inside the viewport when neither side fits', () => {
    const wide = { width: 600, height: 120 };
    expect(
      placeSubmenu({ top: 200 }, { left: 300, right: 700 }, wide, viewport)
    ).toEqual({ top: 195, left: 1000 - VIEWPORT_GUTTER - 600 });
  });

  it('moves up to stay inside the bottom of the viewport', () => {
    expect(placeSubmenu({ top: 650 }, panel, submenu, viewport)).toEqual({
      top: 700 - VIEWPORT_GUTTER - 120,
      left: 504
    });
  });

  it('never goes above the top gutter', () => {
    expect(placeSubmenu({ top: 2 }, panel, submenu, viewport)).toEqual({
      top: VIEWPORT_GUTTER,
      left: 504
    });
    const tall = { width: 190, height: 900 };
    expect(placeSubmenu({ top: 200 }, panel, tall, viewport).top).toBe(
      VIEWPORT_GUTTER
    );
  });
});
