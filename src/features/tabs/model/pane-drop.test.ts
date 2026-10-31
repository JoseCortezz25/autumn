import { describe, expect, it } from 'vitest';
import { isSameDropZone, paneDropZoneAt } from './pane-drop';
import { PANE_SIDES } from './tab-layout';

const container = { left: 100, width: 600 };

describe('paneDropZoneAt', () => {
  it('opens the note at Home (no pane)', () => {
    expect(paneDropZoneAt(300, container, [], false)).toEqual({ kind: 'open' });
  });

  it('splits by halves of the single pane', () => {
    const panes = [container];
    expect(paneDropZoneAt(399, container, panes, false)).toEqual({
      kind: 'side',
      side: PANE_SIDES.start
    });
    expect(paneDropZoneAt(400, container, panes, false)).toEqual({
      kind: 'side',
      side: PANE_SIDES.end
    });
  });

  it('targets the pane under the pointer in a split', () => {
    const panes = [
      { left: 100, width: 200 },
      { left: 309, width: 391 }
    ];
    expect(paneDropZoneAt(150, container, panes, true)).toEqual({
      kind: 'pane',
      index: 0
    });
    expect(paneDropZoneAt(500, container, panes, true)).toEqual({
      kind: 'pane',
      index: 1
    });
    // The divider gap goes to the nearest pane.
    expect(paneDropZoneAt(302, container, panes, true)).toEqual({
      kind: 'pane',
      index: 0
    });
    expect(paneDropZoneAt(307, container, panes, true)).toEqual({
      kind: 'pane',
      index: 1
    });
  });
});

describe('isSameDropZone', () => {
  it('compares zones by value', () => {
    expect(isSameDropZone(null, null)).toBe(true);
    expect(isSameDropZone({ kind: 'open' }, null)).toBe(false);
    expect(
      isSameDropZone(
        { kind: 'side', side: PANE_SIDES.end },
        { kind: 'side', side: PANE_SIDES.end }
      )
    ).toBe(true);
    expect(
      isSameDropZone(
        { kind: 'side', side: PANE_SIDES.end },
        { kind: 'side', side: PANE_SIDES.start }
      )
    ).toBe(false);
    expect(
      isSameDropZone({ kind: 'pane', index: 0 }, { kind: 'pane', index: 1 })
    ).toBe(false);
  });
});
