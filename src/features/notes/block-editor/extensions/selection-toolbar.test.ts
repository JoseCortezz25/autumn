import { describe, expect, it } from 'vitest';
import { toolbarPlacement } from './selection-toolbar';

/** The toolbar's place, as CodeMirror places an `above` tooltip (P-TB-01). */

const SPACE = { top: 100, left: 0, bottom: 800, right: 600 };
const SIZE = { width: 300, height: 34 };

describe('toolbarPlacement', () => {
  it('sits 8 px above the selection, left-aligned with it', () => {
    expect(
      toolbarPlacement({ top: 400, bottom: 420, left: 50 }, SIZE, SPACE, true)
    ).toEqual({ top: 358, left: 50, isAbove: true });
  });

  it('flips below near the top of the pane', () => {
    expect(
      toolbarPlacement({ top: 110, bottom: 130, left: 50 }, SIZE, SPACE, true)
    ).toEqual({ top: 138, left: 50, isAbove: false });
  });

  it('stays inside the pane horizontally', () => {
    expect(
      toolbarPlacement({ top: 400, bottom: 420, left: 500 }, SIZE, SPACE, true)
        ?.left
    ).toBe(300);
  });

  it('is hidden while the selection is scrolled out of the pane', () => {
    expect(
      toolbarPlacement({ top: 40, bottom: 60, left: 50 }, SIZE, SPACE, true)
    ).toBeNull();
  });
});
