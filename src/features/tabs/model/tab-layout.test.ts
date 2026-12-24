import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SPLIT_RATIO,
  MAX_SPLIT_RATIO,
  MIN_SPLIT_RATIO,
  PANE_SIDES,
  TAB_LAYOUT_STORAGE_KEY,
  activeNoteId,
  canSplit,
  createTabLayout,
  isSplitVisible,
  parseTabLayout,
  readTabLayout,
  reduceTabLayout,
  serializeTabLayout,
  splitRatioBounds,
  stripIndexOfTab,
  stripItems,
  visiblePanes,
  writeTabLayout
} from './tab-layout';
import type { TabLayout, TabLayoutAction } from './tab-layout';

function applyTo(layout: TabLayout, ...actions: TabLayoutAction[]): TabLayout {
  return actions.reduce(reduceTabLayout, layout);
}

function run(...actions: TabLayoutAction[]): TabLayout {
  return applyTo(createTabLayout(), ...actions);
}

const noteIdsOf = (layout: TabLayout) => layout.tabs.map(tab => tab.noteId);
const paneNotesOf = (layout: TabLayout) =>
  visiblePanes(layout).map(pane => pane.noteId);

const previewNoteOf = (layout: TabLayout) =>
  layout.tabs.find(tab => tab.id === layout.previewTabId)?.noteId ?? null;

/** A single click followed by the double click it belongs to. */
const doubleClick = (noteId: string): TabLayoutAction[] => [
  { type: 'openNote', noteId },
  { type: 'openNote', noteId },
  { type: 'openNoteInNewTab', noteId }
];

describe('independent split pairs', () => {
  it('preserves both pairs while switching between them and after restoring', () => {
    const layout = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' },
      { type: 'toggleSplit' },
      { type: 'openNoteInNewTab', noteId: 'c' },
      { type: 'openNoteInNewTab', noteId: 'd' },
      { type: 'toggleSplit' }
    );
    expect(stripItems(layout).map(item => item.kind)).toEqual(['pair', 'pair']);
    expect(paneNotesOf(layout)).toEqual(['d', 'c']);
    const restored = parseTabLayout(serializeTabLayout(layout));
    expect(
      paneNotesOf(
        reduceTabLayout(restored, { type: 'activateIndex', index: 0 })
      )
    ).toEqual(['b', 'a']);
    expect(
      paneNotesOf(
        reduceTabLayout(restored, { type: 'activateIndex', index: 2 })
      )
    ).toEqual(['d', 'c']);
  });

  it('pairs two dragged tabs and reorders a pair as a unit', () => {
    const start = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' },
      { type: 'openNoteInNewTab', noteId: 'c' }
    );
    const [a, b, c] = start.tabs;
    const paired = reduceTabLayout(start, {
      type: 'pairTabs',
      sourceTabId: b.id,
      targetTabId: a.id
    });
    expect(paneNotesOf(paired)).toEqual(['a', 'b']);
    const moved = reduceTabLayout(paired, {
      type: 'reorderTabs',
      sourceTabId: a.id,
      targetTabId: c.id,
      position: 'after'
    });
    expect(noteIdsOf(moved)).toEqual(['c', 'a', 'b']);
    expect(stripItems(moved).map(item => item.kind)).toEqual(['tab', 'pair']);
  });

  it('removes only the requested hidden split and preserves the active pair', () => {
    const layout = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' },
      { type: 'toggleSplit' },
      { type: 'openNoteInNewTab', noteId: 'c' },
      { type: 'openNoteInNewTab', noteId: 'd' },
      { type: 'toggleSplit' }
    );
    const a = layout.tabs.find(tab => tab.noteId === 'a');
    expect(a).toBeDefined();
    const next = reduceTabLayout(layout, { type: 'unsplit', tabId: a!.id });
    expect(paneNotesOf(next)).toEqual(['d', 'c']);
    expect(stripItems(next).map(item => item.kind)).toEqual([
      'tab',
      'tab',
      'pair'
    ]);
  });

  it('keeps the other split when closing a tab in a hidden pair', () => {
    const layout = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' },
      { type: 'toggleSplit' },
      { type: 'openNoteInNewTab', noteId: 'c' },
      { type: 'openNoteInNewTab', noteId: 'd' },
      { type: 'toggleSplit' }
    );
    const a = layout.tabs.find(tab => tab.noteId === 'a');
    expect(a).toBeDefined();
    const next = reduceTabLayout(layout, { type: 'closeTab', tabId: a!.id });
    expect(paneNotesOf(next)).toEqual(['d', 'c']);
    expect(stripItems(next).map(item => item.kind)).toEqual(['tab', 'pair']);
  });

  it('number shortcuts focus each individual note in a split', () => {
    const layout = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' },
      { type: 'toggleSplit' }
    );
    expect(
      activeNoteId(reduceTabLayout(layout, { type: 'activateIndex', index: 0 }))
    ).toBe('b');
    expect(
      activeNoteId(reduceTabLayout(layout, { type: 'activateIndex', index: 1 }))
    ).toBe('a');
  });
});

describe('opening notes', () => {
  it('starts with no tabs, showing Home', () => {
    const layout = createTabLayout();
    expect(layout.tabs).toHaveLength(0);
    expect(activeNoteId(layout)).toBeNull();
    expect(visiblePanes(layout)).toEqual([]);
  });

  it('shows the first note in a preview tab and replaces it on a single click', () => {
    const layout = run(
      { type: 'openNote', noteId: 'a' },
      { type: 'openNote', noteId: 'b' }
    );
    expect(noteIdsOf(layout)).toEqual(['b']);
    expect(activeNoteId(layout)).toBe('b');
    expect(previewNoteOf(layout)).toBe('b');
    expect(visiblePanes(layout)).toEqual([
      { noteId: 'b', tabId: layout.tabs[0].id }
    ]);
  });

  it('a double click with no tabs opens a single kept tab', () => {
    const layout = run(...doubleClick('a'));
    expect(noteIdsOf(layout)).toEqual(['a']);
    expect(layout.activeTabId).toBe(layout.tabs[0].id);
    expect(layout.previewTabId).toBeNull();
    expect(layout.looseNoteId).toBeNull();
  });

  it('a double click with an active tab keeps that tab and adds a new one', () => {
    const layout = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      ...doubleClick('b')
    );
    expect(noteIdsOf(layout)).toEqual(['a', 'b']);
    expect(activeNoteId(layout)).toBe('b');
    expect(layout.previewTabId).toBeNull();
  });

  it('opens new tabs right after the active one', () => {
    const layout = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' },
      { type: 'activateIndex', index: 0 },
      { type: 'openNoteInNewTab', noteId: 'c' }
    );
    expect(noteIdsOf(layout)).toEqual(['a', 'c', 'b']);
    expect(activeNoteId(layout)).toBe('c');
  });

  it('appends a new tab at the end when no tab is active', () => {
    const layout = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' },
      { type: 'showHome' },
      { type: 'openNoteInNewTab', noteId: 'c' }
    );
    expect(noteIdsOf(layout)).toEqual(['a', 'b', 'c']);
  });

  it('focuses the tab that already shows the note instead of opening it twice', () => {
    const start = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' }
    );
    const viaClick = reduceTabLayout(start, { type: 'openNote', noteId: 'a' });
    expect(noteIdsOf(viaClick)).toEqual(['a', 'b']);
    expect(activeNoteId(viaClick)).toBe('a');
    const viaNewTab = reduceTabLayout(start, {
      type: 'openNoteInNewTab',
      noteId: 'a'
    });
    expect(noteIdsOf(viaNewTab)).toEqual(['a', 'b']);
    expect(activeNoteId(viaNewTab)).toBe('a');
    // From Home too: the tab is focused rather than a loose copy shown.
    const fromHome = applyTo(
      start,
      { type: 'showHome' },
      { type: 'openNote', noteId: 'b' }
    );
    expect(fromHome.looseNoteId).toBeNull();
    expect(activeNoteId(fromHome)).toBe('b');
  });

  it('Home deactivates every tab without closing any', () => {
    const layout = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' },
      { type: 'showHome' }
    );
    expect(noteIdsOf(layout)).toEqual(['a', 'b']);
    expect(layout.activeTabId).toBeNull();
    expect(activeNoteId(layout)).toBeNull();
    expect(visiblePanes(layout)).toEqual([]);
  });

  it('activating a tab drops the loose note', () => {
    const layout = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'showHome' },
      { type: 'openNote', noteId: 'b' },
      { type: 'activateIndex', index: 0 }
    );
    expect(layout.looseNoteId).toBeNull();
    expect(activeNoteId(layout)).toBe('a');
  });
});

describe('preview tab', () => {
  const twoKeptTabs = (): TabLayout =>
    run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' }
    );
  /** Kept tabs a and b, then c in the preview tab (active). */
  const withPreview = (): TabLayout =>
    reduceTabLayout(twoKeptTabs(), { type: 'openNote', noteId: 'c' });

  it('single clicks never replace a kept tab, only the preview tab', () => {
    const kept = twoKeptTabs();
    const first = reduceTabLayout(kept, { type: 'openNote', noteId: 'c' });
    expect(noteIdsOf(first)).toEqual(['a', 'b', 'c']);
    expect(previewNoteOf(first)).toBe('c');
    expect(activeNoteId(first)).toBe('c');

    const second = reduceTabLayout(first, { type: 'openNote', noteId: 'd' });
    expect(second.tabs).toHaveLength(3);
    expect(second.tabs.slice(0, 2)).toEqual(kept.tabs);
    expect(previewNoteOf(second)).toBe('d');
    expect(activeNoteId(second)).toBe('d');
    expect(second.previewTabId).toBe(first.previewTabId);
  });

  it('opens after the active tab and keeps its place when replaced', () => {
    const layout = applyTo(
      twoKeptTabs(),
      { type: 'activateIndex', index: 0 },
      { type: 'openNote', noteId: 'c' },
      { type: 'activateIndex', index: 2 },
      { type: 'openNote', noteId: 'd' }
    );
    expect(noteIdsOf(layout)).toEqual(['a', 'd', 'b']);
    expect(activeNoteId(layout)).toBe('d');
  });

  it('is reused from Home', () => {
    const layout = applyTo(
      withPreview(),
      { type: 'showHome' },
      { type: 'openNote', noteId: 'd' }
    );
    expect(noteIdsOf(layout)).toEqual(['a', 'b', 'd']);
    expect(activeNoteId(layout)).toBe('d');
    expect(layout.looseNoteId).toBeNull();
  });

  it('is reused while a split is shown, leaving both panes alone', () => {
    const layout = applyTo(
      withPreview(),
      { type: 'activateIndex', index: 0 },
      { type: 'pairTabs', sourceTabId: 'tab-1', targetTabId: 'tab-2' },
      { type: 'openNote', noteId: 'd' }
    );
    expect(noteIdsOf(layout)).toEqual(['b', 'a', 'd']);
    expect(previewNoteOf(layout)).toBe('d');
    expect(stripItems(layout).map(item => item.kind)).toEqual(['pair', 'tab']);
  });

  it('focusing a note that is already open leaves the preview tab alone', () => {
    const start = withPreview();
    expect(reduceTabLayout(start, { type: 'openNote', noteId: 'c' })).toBe(
      start
    );
    const onKept = reduceTabLayout(start, { type: 'openNote', noteId: 'a' });
    expect(onKept.tabs).toEqual(start.tabs);
    expect(activeNoteId(onKept)).toBe('a');
    expect(previewNoteOf(onKept)).toBe('c');
    const back = reduceTabLayout(onKept, { type: 'openNote', noteId: 'c' });
    expect(activeNoteId(back)).toBe('c');
    expect(previewNoteOf(back)).toBe('c');
  });

  it('a double click keeps the tab its first click opened', () => {
    const clicked = withPreview();
    const layout = reduceTabLayout(clicked, {
      type: 'openNoteInNewTab',
      noteId: 'c'
    });
    expect(layout.tabs).toEqual(clicked.tabs);
    expect(layout.previewTabId).toBeNull();
    expect(activeNoteId(layout)).toBe('c');
    const next = reduceTabLayout(layout, { type: 'openNote', noteId: 'd' });
    expect(noteIdsOf(next)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('opening another note in a new tab leaves the preview tab alone', () => {
    const layout = reduceTabLayout(withPreview(), {
      type: 'openNoteInNewTab',
      noteId: 'd'
    });
    expect(noteIdsOf(layout)).toEqual(['a', 'b', 'c', 'd']);
    expect(previewNoteOf(layout)).toBe('c');
    const focused = reduceTabLayout(layout, {
      type: 'openNoteInNewTab',
      noteId: 'a'
    });
    expect(activeNoteId(focused)).toBe('a');
    expect(previewNoteOf(focused)).toBe('c');
  });

  it('keepTab keeps the preview tab and ignores any other tab', () => {
    const start = withPreview();
    const kept = reduceTabLayout(start, {
      type: 'keepTab',
      tabId: start.previewTabId ?? ''
    });
    expect(kept).toEqual({ ...start, previewTabId: null });
    for (const tabId of ['tab-1', 'missing']) {
      expect(reduceTabLayout(start, { type: 'keepTab', tabId })).toBe(start);
    }
    expect(
      reduceTabLayout(kept, { type: 'keepTab', tabId: kept.tabs[2].id })
    ).toBe(kept);
  });

  describe('is kept when it joins a split pair', () => {
    const pairings: Array<[string, TabLayoutAction[]]> = [
      ['toggleSplit from it', [{ type: 'toggleSplit' }]],
      [
        'toggleSplit with it as the partner',
        [{ type: 'activateTab', tabId: 'tab-1' }, { type: 'toggleSplit' }]
      ],
      [
        'moveActiveTabToSide',
        [{ type: 'moveActiveTabToSide', side: PANE_SIDES.end }]
      ],
      [
        'pairTabs as the source',
        [{ type: 'pairTabs', sourceTabId: 'tab-3', targetTabId: 'tab-1' }]
      ],
      [
        'pairTabs as the target',
        [{ type: 'pairTabs', sourceTabId: 'tab-1', targetTabId: 'tab-3' }]
      ],
      [
        'dropNoteToSide next to it',
        [{ type: 'dropNoteToSide', noteId: 'd', side: PANE_SIDES.end }]
      ],
      [
        'dropNoteToSide with its note',
        [
          { type: 'activateTab', tabId: 'tab-1' },
          { type: 'dropNoteToSide', noteId: 'c', side: PANE_SIDES.start }
        ]
      ],
      [
        'dropNoteOnPane with its note',
        [
          { type: 'pairTabs', sourceTabId: 'tab-1', targetTabId: 'tab-2' },
          { type: 'dropNoteOnPane', noteId: 'c', tabId: 'tab-1' }
        ]
      ]
    ];

    it.each(pairings)('%s', (_name, actions) => {
      const layout = applyTo(withPreview(), ...actions);
      expect(isSplitVisible(layout)).toBe(true);
      expect(paneNotesOf(layout)).toContain('c');
      expect(layout.previewTabId).toBeNull();
    });
  });

  it('stays the preview tab when two other tabs are paired', () => {
    const layout = reduceTabLayout(withPreview(), {
      type: 'pairTabs',
      sourceTabId: 'tab-1',
      targetTabId: 'tab-2'
    });
    expect(paneNotesOf(layout)).toEqual(['b', 'a']);
    expect(previewNoteOf(layout)).toBe('c');
  });

  it('closing it forgets it, and reopening it gives a kept tab', () => {
    const closed = reduceTabLayout(withPreview(), { type: 'closeActiveTab' });
    expect(noteIdsOf(closed)).toEqual(['a', 'b']);
    expect(closed.previewTabId).toBeNull();
    const reopened = reduceTabLayout(closed, { type: 'reopenClosedTab' });
    expect(activeNoteId(reopened)).toBe('c');
    expect(reopened.previewTabId).toBeNull();
  });

  it('closing another tab leaves it alone', () => {
    const layout = reduceTabLayout(withPreview(), {
      type: 'closeTab',
      tabId: 'tab-1'
    });
    expect(noteIdsOf(layout)).toEqual(['b', 'c']);
    expect(previewNoteOf(layout)).toBe('c');
  });

  it('deleting its note forgets it', () => {
    for (const action of [
      { type: 'removeNotes', noteIds: ['c'] },
      { type: 'keepNotes', noteIds: ['a', 'b'] }
    ] satisfies TabLayoutAction[]) {
      const layout = reduceTabLayout(withPreview(), action);
      expect(noteIdsOf(layout)).toEqual(['a', 'b']);
      expect(layout.previewTabId).toBeNull();
    }
  });

  describe('persistence', () => {
    /** The stored form of `layout` with `fields` replaced (or removed). */
    const restoreWith = (
      layout: TabLayout,
      fields: Record<string, unknown>
    ): TabLayout =>
      parseTabLayout(
        JSON.stringify({ ...JSON.parse(serializeTabLayout(layout)), ...fields })
      );

    it('round-trips the preview tab', () => {
      const layout = withPreview();
      const restored = parseTabLayout(serializeTabLayout(layout));
      expect(restored).toEqual(layout);
      const next = reduceTabLayout(restored, { type: 'openNote', noteId: 'd' });
      expect(noteIdsOf(next)).toEqual(['a', 'b', 'd']);
    });

    it('restores layouts saved without the field as kept tabs', () => {
      const restored = restoreWith(withPreview(), { previewTabId: undefined });
      expect(noteIdsOf(restored)).toEqual(['a', 'b', 'c']);
      expect(restored.previewTabId).toBeNull();
    });

    it('ignores an unknown or malformed id', () => {
      for (const previewTabId of ['tab-9', '', 3]) {
        expect(
          restoreWith(withPreview(), { previewTabId }).previewTabId
        ).toBeNull();
      }
    });

    it('ignores a tab inside the shown split or another pair', () => {
      const layout = run(
        { type: 'openNoteInNewTab', noteId: 'a' },
        { type: 'openNoteInNewTab', noteId: 'b' },
        { type: 'toggleSplit' },
        { type: 'openNoteInNewTab', noteId: 'c' },
        { type: 'openNoteInNewTab', noteId: 'd' },
        { type: 'toggleSplit' }
      );
      for (const previewTabId of layout.tabs.map(tab => tab.id)) {
        const restored = restoreWith(layout, { previewTabId });
        expect(restored.previewTabId).toBeNull();
        expect(restored.otherSplits).toHaveLength(1);
      }
    });

    it('restores a previously untabbed note next to the preview tab', () => {
      const restored = restoreWith(withPreview(), {
        activeTabId: null,
        looseNoteId: 'd'
      });
      expect(noteIdsOf(restored)).toEqual(['a', 'b', 'c', 'd']);
      expect(activeNoteId(restored)).toBe('d');
      expect(previewNoteOf(restored)).toBe('c');
    });
  });
});

describe('close and switch', () => {
  it('closing the active tab returns to the most recently used one', () => {
    const layout = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' },
      { type: 'openNoteInNewTab', noteId: 'c' },
      { type: 'activateIndex', index: 0 },
      { type: 'activateIndex', index: 2 },
      { type: 'closeActiveTab' }
    );
    expect(noteIdsOf(layout)).toEqual(['a', 'b']);
    expect(activeNoteId(layout)).toBe('a');
  });

  it('closing a background tab keeps the active one', () => {
    const start = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' }
    );
    const layout = reduceTabLayout(start, {
      type: 'closeTab',
      tabId: start.tabs[0].id
    });
    expect(noteIdsOf(layout)).toEqual(['b']);
    expect(activeNoteId(layout)).toBe('b');
  });

  it('closing the last tab returns to Home', () => {
    const layout = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'closeActiveTab' }
    );
    expect(layout.tabs).toHaveLength(0);
    expect(layout.activeTabId).toBeNull();
    expect(visiblePanes(layout)).toEqual([]);
  });

  it('closing the last tab from Home stays on Home', () => {
    const start = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'showHome' }
    );
    const layout = reduceTabLayout(start, {
      type: 'closeTab',
      tabId: start.tabs[0].id
    });
    expect(layout.tabs).toHaveLength(0);
    expect(activeNoteId(layout)).toBeNull();
  });

  it('closing the active tab is a no-op when no tab is active', () => {
    const start = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'showHome' }
    );
    expect(reduceTabLayout(start, { type: 'closeActiveTab' })).toBe(start);
    expect(
      reduceTabLayout(createTabLayout(), { type: 'closeActiveTab' })
    ).toEqual(createTabLayout());
  });

  it('switches by strip index and ignores indexes past the end', () => {
    const start = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' }
    );
    expect(
      activeNoteId(reduceTabLayout(start, { type: 'activateIndex', index: 0 }))
    ).toBe('a');
    expect(reduceTabLayout(start, { type: 'activateIndex', index: 5 })).toBe(
      start
    );
  });

  it('never reuses a tab id', () => {
    const layout = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' },
      { type: 'closeActiveTab' },
      { type: 'openNoteInNewTab', noteId: 'c' }
    );
    const ids = layout.tabs.map(tab => tab.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(['tab-1', 'tab-3']);
  });
});

describe('split view', () => {
  const twoTabs = (): TabLayout =>
    run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' }
    );

  it('pairs the active tab with the most recently used other tab', () => {
    const layout = applyTo(
      run(
        { type: 'openNoteInNewTab', noteId: 'a' },
        { type: 'openNoteInNewTab', noteId: 'b' },
        { type: 'openNoteInNewTab', noteId: 'c' },
        { type: 'activateIndex', index: 0 }
      ),
      { type: 'toggleSplit' }
    );
    expect(isSplitVisible(layout)).toBe(true);
    expect(paneNotesOf(layout)).toEqual(['a', 'c']);
    // The secondary tab moves next to the primary one; one chip in the strip.
    expect(noteIdsOf(layout)).toEqual(['a', 'c', 'b']);
    expect(stripItems(layout).map(item => item.kind)).toEqual(['pair', 'tab']);
    expect(layout.split?.ratio).toBe(DEFAULT_SPLIT_RATIO);
  });

  it('opens a note in a new tab instead of replacing a pane of the split', () => {
    const split = applyTo(twoTabs(), { type: 'toggleSplit' });
    const layout = applyTo(split, { type: 'openNote', noteId: 'c' });
    // The pair keeps both notes; the new note gets its own tab, focused.
    expect(noteIdsOf(layout)).toEqual(['b', 'a', 'c']);
    expect(activeNoteId(layout)).toBe('c');
    expect(isSplitVisible(layout)).toBe(false);
    expect(stripItems(layout).map(item => item.kind)).toEqual(['pair', 'tab']);
    // Back on the pair, both panes are intact.
    const back = applyTo(layout, { type: 'activateIndex', index: 0 });
    expect(paneNotesOf(back)).toEqual(['b', 'a']);
  });

  it('a double click from the split still yields a single new tab', () => {
    const split = applyTo(twoTabs(), { type: 'toggleSplit' });
    const layout = applyTo(split, ...doubleClick('c'));
    expect(noteIdsOf(layout)).toEqual(['b', 'a', 'c']);
    expect(activeNoteId(layout)).toBe('c');
  });

  it('cannot split with fewer than two open notes', () => {
    const single = run({ type: 'openNoteInNewTab', noteId: 'a' });
    expect(canSplit(single)).toBe(false);
    expect(reduceTabLayout(single, { type: 'toggleSplit' })).toBe(single);
    const loose = run({ type: 'openNote', noteId: 'a' });
    expect(canSplit(loose)).toBe(false);
    expect(canSplit(createTabLayout())).toBe(false);
    // Home with tabs: nothing is shown to pair.
    const home = applyTo(twoTabs(), { type: 'showHome' });
    expect(canSplit(home)).toBe(false);
    expect(reduceTabLayout(home, { type: 'toggleSplit' })).toBe(home);
  });

  it('a loose note becomes a tab and pairs with the last used tab', () => {
    const start = applyTo(
      twoTabs(),
      { type: 'showHome' },
      { type: 'openNote', noteId: 'c' }
    );
    expect(canSplit(start)).toBe(true);
    const layout = reduceTabLayout(start, { type: 'toggleSplit' });
    expect(paneNotesOf(layout)).toEqual(['c', 'b']);
    expect(layout.looseNoteId).toBeNull();
    expect(noteIdsOf(layout)).toEqual(['a', 'c', 'b']);
  });

  it('focuses the other pane when its note is opened again', () => {
    const layout = applyTo(
      twoTabs(),
      { type: 'toggleSplit' },
      { type: 'openNote', noteId: 'a' }
    );
    expect(paneNotesOf(layout)).toEqual(['b', 'a']);
    expect(activeNoteId(layout)).toBe('a');
  });

  it('unsplits into two normal tabs, keeping the focused note in view', () => {
    const layout = applyTo(
      twoTabs(),
      { type: 'toggleSplit' },
      { type: 'toggleSplit' }
    );
    expect(layout.split).toBeNull();
    expect(noteIdsOf(layout)).toHaveLength(2);
    expect(paneNotesOf(layout)).toEqual(['b']);
  });

  it('keeps the pair while another tab is shown, and the chip restores the last pane', () => {
    const layout = applyTo(
      twoTabs(),
      { type: 'toggleSplit' },
      { type: 'openNoteInNewTab', noteId: 'c' }
    );
    expect(isSplitVisible(layout)).toBe(false);
    expect(paneNotesOf(layout)).toEqual(['c']);
    const back = reduceTabLayout(layout, { type: 'activateIndex', index: 0 });
    expect(paneNotesOf(back)).toEqual(['b', 'a']);
    expect(activeNoteId(back)).toBe('b');
  });

  it('re-pairs when split is toggled from a tab outside the pair', () => {
    const layout = applyTo(
      twoTabs(),
      { type: 'toggleSplit' },
      { type: 'openNoteInNewTab', noteId: 'c' },
      { type: 'toggleSplit' }
    );
    expect(paneNotesOf(layout)).toEqual(['c', 'b']);
    expect(
      stripItems(layout).filter(item => item.kind === 'pair')
    ).toHaveLength(1);
  });

  it('clamps the divider ratio', () => {
    const split = applyTo(twoTabs(), { type: 'toggleSplit' });
    expect(
      reduceTabLayout(split, { type: 'setSplitRatio', ratio: 0.01 }).split
        ?.ratio
    ).toBe(MIN_SPLIT_RATIO);
    expect(
      reduceTabLayout(split, { type: 'setSplitRatio', ratio: 2 }).split?.ratio
    ).toBe(MAX_SPLIT_RATIO);
    expect(
      reduceTabLayout(split, { type: 'setSplitRatio', ratio: Number.NaN }).split
        ?.ratio
    ).toBe(DEFAULT_SPLIT_RATIO);
    const unsplit = twoTabs();
    expect(
      reduceTabLayout(unsplit, { type: 'setSplitRatio', ratio: 0.3 })
    ).toBe(unsplit);
  });

  it('closing a pane falls back to its partner as a single tab', () => {
    const split = applyTo(twoTabs(), { type: 'toggleSplit' });
    const layout = reduceTabLayout(split, { type: 'closeActiveTab' });
    expect(layout.split).toBeNull();
    expect(paneNotesOf(layout)).toEqual(['a']);
  });

  it('a double click in a pane keeps the pane note and opens a new tab', () => {
    const layout = applyTo(
      twoTabs(),
      { type: 'toggleSplit' },
      ...doubleClick('c')
    );
    expect(noteIdsOf(layout)).toEqual(['b', 'a', 'c']);
    expect(layout.split).not.toBeNull();
    expect(paneNotesOf(layout)).toEqual(['c']);
  });

  it('numbers strip items with the pair counted once', () => {
    const layout = applyTo(
      twoTabs(),
      { type: 'openNoteInNewTab', noteId: 'c' },
      { type: 'activateIndex', index: 0 },
      { type: 'toggleSplit' }
    );
    expect(stripItems(layout)).toHaveLength(2);
    const [, last] = layout.tabs;
    expect(stripIndexOfTab(layout, last.id)).toBe(0);
    expect(stripIndexOfTab(layout, 'missing')).toBe(-1);
  });
});

describe('splitRatioBounds', () => {
  it('keeps both panes at least the minimum width', () => {
    const wide = splitRatioBounds(1000, 320);
    expect(wide.min).toBeCloseTo(0.32);
    expect(wide.max).toBeCloseTo(0.68);
    expect(splitRatioBounds(600, 320)).toEqual({ min: 0.5, max: 0.5 });
    expect(splitRatioBounds(10000, 320)).toEqual({ min: 0.1, max: 0.9 });
  });
});

describe('deleted notes', () => {
  it('closes the tabs of deleted notes', () => {
    const layout = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' },
      { type: 'removeNotes', noteIds: ['b'] }
    );
    expect(noteIdsOf(layout)).toEqual(['a']);
    expect(activeNoteId(layout)).toBe('a');
  });

  it('a pair falls back to a single tab when one of its notes is deleted', () => {
    const layout = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' },
      { type: 'toggleSplit' },
      { type: 'removeNotes', noteIds: ['a'] }
    );
    expect(layout.split).toBeNull();
    expect(noteIdsOf(layout)).toEqual(['b']);
  });

  it('keeps only notes that still exist, the loose note included', () => {
    const layout = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'gone' },
      { type: 'showHome' },
      { type: 'openNote', noteId: 'also-gone' },
      { type: 'keepNotes', noteIds: ['a'] }
    );
    expect(noteIdsOf(layout)).toEqual(['a']);
    expect(layout.looseNoteId).toBeNull();
  });

  it('deleting the only open note leaves Home, never a loose copy', () => {
    const tabbed = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'removeNotes', noteIds: ['a'] }
    );
    expect(tabbed.tabs).toHaveLength(0);
    expect(activeNoteId(tabbed)).toBeNull();
    const loose = run(
      { type: 'openNote', noteId: 'a' },
      { type: 'removeNotes', noteIds: ['a'] }
    );
    expect(activeNoteId(loose)).toBeNull();
  });
});

describe('persistence', () => {
  it('round-trips tabs, the active tab, the split pair and its ratio', () => {
    const layout = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' },
      { type: 'toggleSplit' },
      { type: 'setSplitRatio', ratio: 0.35 },
      { type: 'openNoteInNewTab', noteId: 'c' }
    );
    const restored = parseTabLayout(serializeTabLayout(layout));
    expect(restored.tabs).toEqual(layout.tabs);
    expect(restored.activeTabId).toBe(layout.activeTabId);
    expect(restored.split).toEqual(layout.split);
    // New tabs get fresh ids after a restore.
    const next = reduceTabLayout(restored, {
      type: 'openNoteInNewTab',
      noteId: 'd'
    });
    const ids = next.tabs.map(tab => tab.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('round-trips Home and the loose note', () => {
    const home = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'showHome' }
    );
    const restoredHome = parseTabLayout(serializeTabLayout(home));
    expect(restoredHome.activeTabId).toBeNull();
    expect(activeNoteId(restoredHome)).toBeNull();
    const loose = applyTo(home, { type: 'openNote', noteId: 'b' });
    expect(activeNoteId(parseTabLayout(serializeTabLayout(loose)))).toBe('b');
  });

  it('falls back to no tabs on missing, malformed or foreign data', () => {
    for (const raw of [
      null,
      '',
      'not json',
      '[]',
      '{"version":4,"tabs":[{"id":"t","noteId":"a"}]}',
      '{"version":2,"tabs":"nope"}',
      '{"version":2,"tabs":[{"noteId":"a"}]}',
      '{"version":2,"tabs":[{"id":"t","noteId":null}]}'
    ]) {
      expect(parseTabLayout(raw)).toEqual(createTabLayout());
    }
  });

  it('restores a previously untabbed note as an active tab', () => {
    const restored = parseTabLayout(
      JSON.stringify({
        version: 3,
        tabs: [],
        activeTabId: null,
        looseNoteId: 'a'
      })
    );
    expect(restored.tabs).toHaveLength(1);
    expect(activeNoteId(restored)).toBe('a');
    expect(restored.activeTabId).toBe(restored.tabs[0].id);
    expect(restored.previewTabId).toBeNull();
    expect(restored.looseNoteId).toBeNull();
  });

  it('drops empty tabs, duplicate ids and notes, a stale active tab and a broken split', () => {
    const restored = parseTabLayout(
      JSON.stringify({
        version: 2,
        tabs: [
          { id: 'tab-1', noteId: 'a' },
          { id: 'tab-1', noteId: 'b' },
          { id: 'tab-2', noteId: 'a' },
          { id: 'tab-3', noteId: 42 },
          { id: 'tab-5', noteId: null },
          { id: 'tab-4', noteId: 'c' }
        ],
        activeTabId: 'tab-9',
        looseNoteId: 'a',
        split: { primaryTabId: 'tab-1', secondaryTabId: 'tab-9', ratio: 0.5 },
        recentTabIds: ['tab-4', 'nope', 7]
      })
    );
    expect(restored.tabs).toEqual([
      { id: 'tab-1', noteId: 'a' },
      { id: 'tab-4', noteId: 'c' }
    ]);
    expect(restored.activeTabId).toBeNull();
    // "a" already has a tab, so it is not restored as a loose copy too.
    expect(restored.looseNoteId).toBeNull();
    expect(restored.split).toBeNull();
    expect(restored.recentTabIds).toEqual(['tab-4']);
    expect(restored.nextTabNumber).toBe(5);
  });

  it('migrates version 1 layouts, dropping their empty Home tabs', () => {
    const restored = parseTabLayout(
      JSON.stringify({
        version: 1,
        tabs: [
          { id: 'tab-1', noteId: 'a' },
          { id: 'tab-2', noteId: null }
        ],
        activeTabId: 'tab-2',
        split: { primaryTabId: 'tab-1', secondaryTabId: 'tab-2', ratio: 0.5 },
        recentTabIds: ['tab-2', 'tab-1']
      })
    );
    expect(restored.tabs).toEqual([{ id: 'tab-1', noteId: 'a' }]);
    expect(restored.activeTabId).toBeNull();
    expect(activeNoteId(restored)).toBeNull();
    expect(restored.split).toBeNull();
  });

  it('clamps a restored ratio and puts the pair back next to each other', () => {
    const restored = parseTabLayout(
      JSON.stringify({
        version: 2,
        tabs: [
          { id: 'tab-1', noteId: 'a' },
          { id: 'tab-2', noteId: 'b' },
          { id: 'tab-3', noteId: 'c' }
        ],
        activeTabId: 'tab-1',
        looseNoteId: null,
        split: { primaryTabId: 'tab-1', secondaryTabId: 'tab-3', ratio: 5 },
        recentTabIds: []
      })
    );
    expect(restored.tabs.map(tab => tab.id)).toEqual([
      'tab-1',
      'tab-3',
      'tab-2'
    ]);
    expect(restored.split?.ratio).toBe(MAX_SPLIT_RATIO);
    expect(restored.recentTabIds).toEqual(['tab-1']);
  });

  it('survives storage that throws', () => {
    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      }
    };
    expect(readTabLayout(throwing)).toEqual(createTabLayout());
    expect(() => writeTabLayout(throwing, createTabLayout())).not.toThrow();
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => void memory.set(key, value)
    };
    const layout = run({ type: 'openNoteInNewTab', noteId: 'a' });
    writeTabLayout(storage, layout);
    expect(memory.has(TAB_LAYOUT_STORAGE_KEY)).toBe(true);
    expect(readTabLayout(storage).tabs).toEqual(layout.tabs);
  });
});

describe('dropping a dragged note', () => {
  const tabbed = (...noteIds: string[]): TabLayoutAction[] =>
    noteIds.map(noteId => ({ type: 'openNoteInNewTab', noteId }));
  const activeNote = (layout: TabLayout) => activeNoteId(layout);

  it('onto the right half splits with the dragged note on the right, focused', () => {
    const layout = run(...tabbed('a'), {
      type: 'dropNoteToSide',
      noteId: 'b',
      side: PANE_SIDES.end
    });
    expect(paneNotesOf(layout)).toEqual(['a', 'b']);
    expect(noteIdsOf(layout)).toEqual(['a', 'b']);
    expect(isSplitVisible(layout)).toBe(true);
    expect(activeNote(layout)).toBe('b');
    expect(stripItems(layout)).toHaveLength(1);
  });

  it('onto the left half puts the dragged note on the left', () => {
    const layout = run(...tabbed('a'), {
      type: 'dropNoteToSide',
      noteId: 'b',
      side: PANE_SIDES.start
    });
    expect(paneNotesOf(layout)).toEqual(['b', 'a']);
    expect(noteIdsOf(layout)).toEqual(['b', 'a']);
    expect(activeNote(layout)).toBe('b');
  });

  it('promotes a loose note so the pair is made of two tabs', () => {
    const layout = run(
      { type: 'openNote', noteId: 'a' },
      { type: 'dropNoteToSide', noteId: 'b', side: PANE_SIDES.end }
    );
    expect(noteIdsOf(layout)).toEqual(['a', 'b']);
    expect(layout.looseNoteId).toBeNull();
    expect(paneNotesOf(layout)).toEqual(['a', 'b']);
    expect(visiblePanes(layout).every(pane => pane.tabId !== null)).toBe(true);
  });

  it('reuses the tab a dragged note already has (never opens it twice)', () => {
    const layout = run(
      ...tabbed('a', 'b', 'c'),
      {
        type: 'activateTab',
        tabId: 'tab-1'
      },
      { type: 'dropNoteToSide', noteId: 'c', side: PANE_SIDES.end }
    );
    expect(noteIdsOf(layout)).toEqual(['a', 'c', 'b']);
    expect(paneNotesOf(layout)).toEqual(['a', 'c']);
    expect(layout.tabs).toHaveLength(3);
  });

  it('dropping the shown note onto its own pane changes nothing', () => {
    const before = run(...tabbed('a', 'b'));
    const after = reduceTabLayout(before, {
      type: 'dropNoteToSide',
      noteId: 'b',
      side: PANE_SIDES.end
    });
    expect(after).toBe(before);
  });

  it('at Home it opens the note in a tab without splitting', () => {
    const layout = run(
      ...tabbed('a'),
      { type: 'showHome' },
      {
        type: 'dropNoteToSide',
        noteId: 'b',
        side: PANE_SIDES.start
      }
    );
    expect(paneNotesOf(layout)).toEqual(['b']);
    expect(layout.split).toBeNull();
    expect(noteIdsOf(layout)).toEqual(['a', 'b']);
  });

  it('a new side drop replaces a hidden pair', () => {
    const layout = run(
      ...tabbed('a', 'b', 'c'),
      { type: 'toggleSplit' },
      { type: 'activateTab', tabId: 'tab-1' },
      { type: 'dropNoteToSide', noteId: 'd', side: PANE_SIDES.end }
    );
    expect(paneNotesOf(layout)).toEqual(['a', 'd']);
    expect(layout.split?.primaryTabId).toBe('tab-1');
  });

  it('keeps the current split ratio', () => {
    const layout = run(
      ...tabbed('a', 'b'),
      { type: 'toggleSplit' },
      { type: 'setSplitRatio', ratio: 0.3 },
      { type: 'unsplit' },
      { type: 'dropNoteToSide', noteId: 'c', side: PANE_SIDES.end }
    );
    expect(layout.split?.ratio).toBe(DEFAULT_SPLIT_RATIO);
    const kept = run(
      ...tabbed('a', 'b', 'c'),
      { type: 'toggleSplit' },
      { type: 'setSplitRatio', ratio: 0.3 },
      { type: 'activateTab', tabId: 'tab-1' },
      { type: 'dropNoteToSide', noteId: 'd', side: PANE_SIDES.end }
    );
    expect(kept.split?.ratio).toBe(0.3);
  });

  it('is ignored while the split is visible (pane drops handle it)', () => {
    const before = run(...tabbed('a', 'b'), { type: 'toggleSplit' });
    expect(
      reduceTabLayout(before, {
        type: 'dropNoteToSide',
        noteId: 'c',
        side: PANE_SIDES.end
      })
    ).toBe(before);
  });

  describe('onto a pane of the split', () => {
    // Panes: b (tab-2, left) | a (tab-1, right), b focused.
    const splitAB = () => run(...tabbed('a', 'b'), { type: 'toggleSplit' });

    it('a new note takes the pane; the replaced note keeps its tab', () => {
      const before = splitAB();
      expect(paneNotesOf(before)).toEqual(['b', 'a']);
      const layout = reduceTabLayout(before, {
        type: 'dropNoteOnPane',
        noteId: 'c',
        tabId: 'tab-1'
      });
      expect(paneNotesOf(layout)).toEqual(['b', 'c']);
      expect(noteIdsOf(layout).sort()).toEqual(['a', 'b', 'c']);
      expect(activeNote(layout)).toBe('c');
      expect(stripItems(layout)).toHaveLength(2);
    });

    it('replacing the left pane keeps the right one in place', () => {
      const layout = reduceTabLayout(splitAB(), {
        type: 'dropNoteOnPane',
        noteId: 'c',
        tabId: 'tab-2'
      });
      expect(paneNotesOf(layout)).toEqual(['c', 'a']);
      expect(activeNote(layout)).toBe('c');
    });

    it('a note with a tab elsewhere moves into the pane (no duplicate)', () => {
      const before = applyTo(
        run(...tabbed('a', 'b', 'c'), { type: 'activateTab', tabId: 'tab-1' }),
        { type: 'toggleSplit' }
      );
      const panesBefore = paneNotesOf(before);
      const layout = reduceTabLayout(before, {
        type: 'dropNoteOnPane',
        noteId: 'b',
        tabId: visiblePanes(before)[1].tabId ?? ''
      });
      expect(paneNotesOf(layout)).toEqual([panesBefore[0], 'b']);
      expect(layout.tabs).toHaveLength(3);
    });

    it('the note of the other pane swaps sides', () => {
      const before = applyTo(splitAB(), {
        type: 'setSplitRatio',
        ratio: 0.3
      });
      const layout = reduceTabLayout(before, {
        type: 'dropNoteOnPane',
        noteId: 'b',
        tabId: 'tab-1'
      });
      expect(paneNotesOf(layout)).toEqual(['a', 'b']);
      expect(layout.tabs).toHaveLength(2);
      expect(activeNote(layout)).toBe('b');
      expect(layout.split?.ratio).toBe(0.3);
    });

    it('the note already in that pane is only focused', () => {
      const before = splitAB();
      const layout = reduceTabLayout(before, {
        type: 'dropNoteOnPane',
        noteId: 'a',
        tabId: 'tab-1'
      });
      expect(paneNotesOf(layout)).toEqual(['b', 'a']);
      expect(activeNote(layout)).toBe('a');
      expect(layout.tabs).toEqual(before.tabs);
    });

    it('is ignored for a tab outside the visible split', () => {
      const before = applyTo(run(...tabbed('a', 'b', 'c')), {
        type: 'toggleSplit'
      });
      const outside = before.tabs.find(
        tab => !visiblePanes(before).some(pane => pane.tabId === tab.id)
      );
      expect(
        reduceTabLayout(before, {
          type: 'dropNoteOnPane',
          noteId: 'd',
          tabId: outside?.id ?? ''
        })
      ).toBe(before);
    });
  });
});

describe('keyboard navigation', () => {
  const threeTabs = (): TabLayout =>
    run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' },
      { type: 'openNoteInNewTab', noteId: 'c' }
    );

  it('moves to the next and previous tab, wrapping at both ends', () => {
    const start = threeTabs();
    expect(activeNoteId(start)).toBe('c');
    const next = reduceTabLayout(start, {
      type: 'activateAdjacentTab',
      offset: 1
    });
    expect(activeNoteId(next)).toBe('a');
    const previous = reduceTabLayout(next, {
      type: 'activateAdjacentTab',
      offset: -1
    });
    expect(activeNoteId(previous)).toBe('c');
    expect(
      activeNoteId(
        reduceTabLayout(previous, { type: 'activateAdjacentTab', offset: -1 })
      )
    ).toBe('b');
  });

  it('starts from the first or last tab when no tab is active', () => {
    const home = applyTo(threeTabs(), { type: 'showHome' });
    expect(
      activeNoteId(
        reduceTabLayout(home, { type: 'activateAdjacentTab', offset: 1 })
      )
    ).toBe('a');
    expect(
      activeNoteId(
        reduceTabLayout(home, { type: 'activateAdjacentTab', offset: -1 })
      )
    ).toBe('c');
    const empty = createTabLayout();
    expect(
      reduceTabLayout(empty, { type: 'activateAdjacentTab', offset: 1 })
    ).toBe(empty);
  });

  it('activates the last tab', () => {
    const start = applyTo(threeTabs(), { type: 'activateIndex', index: 0 });
    expect(
      activeNoteId(reduceTabLayout(start, { type: 'activateLastTab' }))
    ).toBe('c');
    const empty = createTabLayout();
    expect(reduceTabLayout(empty, { type: 'activateLastTab' })).toBe(empty);
  });
});

describe('closing the last tab of a pane', () => {
  it('merges the split and keeps the other pane focused', () => {
    const layout = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' },
      { type: 'toggleSplit' },
      { type: 'closeActiveTab' }
    );
    expect(isSplitVisible(layout)).toBe(false);
    expect(paneNotesOf(layout)).toEqual(['a']);
  });
});

describe('reopening closed tabs', () => {
  it('reopens closed tabs, most recent first', () => {
    const start = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' },
      { type: 'openNoteInNewTab', noteId: 'c' },
      { type: 'closeActiveTab' },
      { type: 'closeActiveTab' }
    );
    expect(noteIdsOf(start)).toEqual(['a']);
    expect(start.closedNoteIds).toEqual(['b', 'c']);
    const once = reduceTabLayout(start, { type: 'reopenClosedTab' });
    expect(activeNoteId(once)).toBe('b');
    expect(noteIdsOf(once)).toEqual(['a', 'b']);
    const twice = reduceTabLayout(once, { type: 'reopenClosedTab' });
    expect(activeNoteId(twice)).toBe('c');
    expect(twice.closedNoteIds).toEqual([]);
    expect(reduceTabLayout(twice, { type: 'reopenClosedTab' })).toBe(twice);
  });

  it('forgets deleted notes and never remembers their tabs', () => {
    const start = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' },
      { type: 'openNoteInNewTab', noteId: 'c' },
      { type: 'closeActiveTab' },
      { type: 'removeNotes', noteIds: ['b'] }
    );
    expect(start.closedNoteIds).toEqual(['c']);
    const kept = reduceTabLayout(start, { type: 'keepNotes', noteIds: ['a'] });
    expect(kept.closedNoteIds).toEqual([]);
  });

  it('is not persisted', () => {
    const start = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' },
      { type: 'closeActiveTab' }
    );
    expect(parseTabLayout(serializeTabLayout(start)).closedNoteIds).toEqual([]);
  });
});

describe('keyboard split control', () => {
  const twoTabs = (): TabLayout =>
    run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' }
    );

  it('opens the active tab in a new split to the right or left', () => {
    const right = reduceTabLayout(twoTabs(), {
      type: 'moveActiveTabToSide',
      side: PANE_SIDES.end
    });
    expect(paneNotesOf(right)).toEqual(['a', 'b']);
    expect(activeNoteId(right)).toBe('b');
    const left = reduceTabLayout(twoTabs(), {
      type: 'moveActiveTabToSide',
      side: PANE_SIDES.start
    });
    expect(paneNotesOf(left)).toEqual(['b', 'a']);
    expect(activeNoteId(left)).toBe('b');
  });

  it('promotes a loose note before splitting', () => {
    const start = applyTo(
      twoTabs(),
      { type: 'showHome' },
      {
        type: 'openNote',
        noteId: 'c'
      }
    );
    const layout = reduceTabLayout(start, {
      type: 'moveActiveTabToSide',
      side: PANE_SIDES.end
    });
    expect(isSplitVisible(layout)).toBe(true);
    expect(paneNotesOf(layout)[1]).toBe('c');
    expect(activeNoteId(layout)).toBe('c');
  });

  it('does nothing without a second note to pair with', () => {
    const single = run({ type: 'openNoteInNewTab', noteId: 'a' });
    expect(
      reduceTabLayout(single, {
        type: 'moveActiveTabToSide',
        side: PANE_SIDES.end
      })
    ).toBe(single);
  });

  it('moving the tab out of its pane merges the split', () => {
    const split = reduceTabLayout(twoTabs(), {
      type: 'moveActiveTabToSide',
      side: PANE_SIDES.end
    });
    expect(
      reduceTabLayout(split, {
        type: 'moveActiveTabToSide',
        side: PANE_SIDES.end
      })
    ).toBe(split);
    const merged = reduceTabLayout(split, {
      type: 'moveActiveTabToSide',
      side: PANE_SIDES.start
    });
    expect(isSplitVisible(merged)).toBe(false);
    expect(paneNotesOf(merged)).toEqual(['b']);
    expect(noteIdsOf(merged)).toEqual(['a', 'b']);
  });

  it('moves focus between the panes of the visible split', () => {
    const split = reduceTabLayout(twoTabs(), {
      type: 'moveActiveTabToSide',
      side: PANE_SIDES.end
    });
    const left = reduceTabLayout(split, {
      type: 'focusPaneSide',
      side: PANE_SIDES.start
    });
    expect(activeNoteId(left)).toBe('a');
    expect(paneNotesOf(left)).toEqual(['a', 'b']);
    expect(
      reduceTabLayout(left, { type: 'focusPaneSide', side: PANE_SIDES.start })
    ).toBe(left);
    const single = twoTabs();
    expect(
      reduceTabLayout(single, { type: 'focusPaneSide', side: PANE_SIDES.end })
    ).toBe(single);
  });

  it('merges every split pair, keeping every tab', () => {
    const layout = run(
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' },
      { type: 'toggleSplit' },
      { type: 'openNoteInNewTab', noteId: 'c' },
      { type: 'openNoteInNewTab', noteId: 'd' },
      { type: 'toggleSplit' }
    );
    const merged = reduceTabLayout(layout, { type: 'mergeSplits' });
    expect(merged.split).toBeNull();
    expect(merged.otherSplits).toEqual([]);
    expect([...noteIdsOf(merged)].sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(stripItems(merged).every(item => item.kind === 'tab')).toBe(true);
    expect(activeNoteId(merged)).toBe(activeNoteId(layout));
    expect(reduceTabLayout(merged, { type: 'mergeSplits' })).toBe(merged);
  });
});

describe('preview tab id that points nowhere', () => {
  it.each([
    ['missing', undefined],
    ['dangling', 'tab-gone']
  ])('opens a new preview tab when the id is %s', (_case, previewTabId) => {
    const kept = reduceTabLayout(createTabLayout(), {
      type: 'openNoteInNewTab',
      noteId: 'kept-note'
    });
    // A hot reload can keep in-memory state from before the field existed.
    const stale = { ...kept, previewTabId } as TabLayout;

    const next = reduceTabLayout(stale, {
      type: 'openNote',
      noteId: 'clicked-note'
    });

    expect(next.tabs.map(tab => tab.noteId)).toEqual([
      'kept-note',
      'clicked-note'
    ]);
    expect(next.activeTabId).toBe(next.tabs[1].id);
    expect(next.previewTabId).toBe(next.tabs[1].id);
  });
});
