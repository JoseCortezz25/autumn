/**
 * Pure state of the main area's tabs and split view (presentation state).
 *
 * - Tabs only ever hold notes; there is no empty or Home tab. Zero tabs is a
 *   normal state.
 * - What the main area shows: the active tab (or the split pair it belongs
 *   to); with no active tab, the "loose" note (opened without a tab); with
 *   neither, Home.
 * - A single click on a note navigates (it replaces the active tab's note, or
 *   the loose note when no tab is active). A double click promotes it to its
 *   own tab. The first click of a double click already navigated, so the
 *   promotion undoes that replacement (`lastNavigation`) instead of leaving
 *   the note in two places.
 * - A note is open in at most one tab: opening it again focuses that tab, so
 *   two editors never autosave the same note against each other.
 * - Several split pairs can exist, but only the active pair is visible. Each
 *   pair occupies one strip item and holds exactly two adjacent tabs.
 */

export interface Tab {
  id: string;
  noteId: string;
}

export interface SplitPair {
  primaryTabId: string;
  secondaryTabId: string;
  /** Share of the width the primary pane takes (0–1). */
  ratio: number;
}

/** The single-click replacement a following double click may undo. */
export interface LastNavigation {
  tabId: string;
  previousNoteId: string;
  noteId: string;
}

export interface TabLayout {
  /** Strip order. */
  tabs: ReadonlyArray<Tab>;
  /** `null`: no tab is active (the loose note or Home is shown). */
  activeTabId: string | null;
  /** Note shown without a tab while no tab is active (`null`: Home). */
  looseNoteId: string | null;
  split: SplitPair | null;
  /** Other retained pairs; `split` is the most recently selected pair. */
  otherSplits: ReadonlyArray<SplitPair>;
  /** Most recently active first (used to pick split partners and fallbacks). */
  recentTabIds: ReadonlyArray<string>;
  /** Counter for new tab ids (`tab-<n>`), so the reducer stays pure. */
  nextTabNumber: number;
  /** Not persisted; cleared by every action other than a no-op `openNote`. */
  lastNavigation: LastNavigation | null;
  /**
   * Notes of the tabs the person closed, most recent first (Cmd/Ctrl+Shift+T
   * reopens them). Not persisted; deleted notes are dropped from it.
   */
  closedNoteIds: ReadonlyArray<string>;
}

/** One entry of the strip: a tab, or the split pair shown as one chip. */
export type StripItem =
  { kind: 'tab'; tab: Tab } | { kind: 'pair'; primary: Tab; secondary: Tab };

/** A note rendered in the main area, with the tab that holds it (if any). */
export interface ViewPane {
  noteId: string;
  /** `null`: the loose note (no tab). */
  tabId: string | null;
}

/** Which half of the single pane a dragged note was dropped on. */
export const PANE_SIDES = { start: 'start', end: 'end' } as const;
export type PaneSide = (typeof PANE_SIDES)[keyof typeof PANE_SIDES];

export type TabLayoutAction =
  /** Single click (sidebar, palette, wikilink, graph): navigate, no new tab. */
  | { type: 'openNote'; noteId: string }
  /** Double click or Cmd/Ctrl+click: the note gets (or focuses) its own tab. */
  | { type: 'openNoteInNewTab'; noteId: string }
  | { type: 'closeTab'; tabId: string }
  /** No-op when no tab is active. */
  | { type: 'closeActiveTab' }
  | { type: 'activateTab'; tabId: string }
  /** Cmd/Ctrl+1…9: the individual tab at `index`, including split halves. */
  | { type: 'activateIndex'; index: number }
  /** Cmd/Ctrl+9: the last individual tab. */
  | { type: 'activateLastTab' }
  /** Next (`1`) or previous (`-1`) individual tab, wrapping at both ends. */
  | { type: 'activateAdjacentTab'; offset: 1 | -1 }
  /** Reopens the most recently closed tab (no-op when there is none). */
  | { type: 'reopenClosedTab' }
  /** Focuses the pane on `side` of the visible split (no-op without one). */
  | { type: 'focusPaneSide'; side: PaneSide }
  /**
   * Without a visible split: opens the active note in a new split on `side`,
   * paired with the most recently used tab. With one: moving the tab out of
   * its pane leaves that pane empty, so the split merges (the tab stays).
   */
  | { type: 'moveActiveTabToSide'; side: PaneSide }
  /** Every split pair (visible or not) becomes plain tabs again. */
  | { type: 'mergeSplits' }
  /** Home: no tab active, no loose note; the tabs stay in the strip. */
  | { type: 'showHome' }
  | { type: 'toggleSplit' }
  | { type: 'unsplit'; tabId?: string }
  | { type: 'pairTabs'; sourceTabId: string; targetTabId: string }
  | {
      type: 'reorderTabs';
      sourceTabId: string;
      targetTabId: string;
      position: 'before' | 'after';
    }
  | { type: 'setSplitRatio'; ratio: number }
  /**
   * A note dragged onto one half of the single pane: the shown note and the
   * dragged one become a split pair, the dragged note on `side` (focused).
   * At Home it simply opens in a tab.
   */
  | { type: 'dropNoteToSide'; noteId: string; side: PaneSide }
  /** A note dragged onto a pane of the visible split: it takes that pane. */
  | { type: 'dropNoteOnPane'; noteId: string; tabId: string }
  /** Notes that were deleted: their tabs (and panes) close. */
  | { type: 'removeNotes'; noteIds: ReadonlyArray<string> }
  /** Every existing note id: tabs of notes that no longer exist close. */
  | { type: 'keepNotes'; noteIds: ReadonlyArray<string> };

export const DEFAULT_SPLIT_RATIO = 0.5;
export const MIN_SPLIT_RATIO = 0.1;
export const MAX_SPLIT_RATIO = 0.9;

function tabIdOf(number: number): string {
  return `tab-${number}`;
}

export function createTabLayout(): TabLayout {
  return {
    tabs: [],
    activeTabId: null,
    looseNoteId: null,
    split: null,
    otherSplits: [],
    recentTabIds: [],
    nextTabNumber: 1,
    lastNavigation: null,
    closedNoteIds: []
  };
}

/** How many closed tabs Cmd/Ctrl+Shift+T can reopen. */
export const MAX_CLOSED_TABS = 20;

export function clampSplitRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) {
    return DEFAULT_SPLIT_RATIO;
  }
  return Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, ratio));
}

/**
 * Ratio limits that keep both panes at least `minPaneWidth` wide in a row
 * `containerWidth` wide (a row too narrow for two minimum panes stays 50/50).
 */
export function splitRatioBounds(
  containerWidth: number,
  minPaneWidth: number
): { min: number; max: number } {
  if (containerWidth <= minPaneWidth * 2) {
    return { min: DEFAULT_SPLIT_RATIO, max: DEFAULT_SPLIT_RATIO };
  }
  const min = Math.max(MIN_SPLIT_RATIO, minPaneWidth / containerWidth);
  return { min, max: 1 - min };
}

export function findTab(layout: TabLayout, tabId: string): Tab | undefined {
  return layout.tabs.find(tab => tab.id === tabId);
}

export function activeTab(layout: TabLayout): Tab | null {
  return layout.activeTabId === null
    ? null
    : (findTab(layout, layout.activeTabId) ?? null);
}

/** Note of the focused tab/pane, else the loose note (`null`: Home). */
export function activeNoteId(layout: TabLayout): string | null {
  return activeTab(layout)?.noteId ?? layout.looseNoteId;
}

export function isInSplit(layout: TabLayout, tabId: string): boolean {
  return (
    layout.split !== null &&
    (layout.split.primaryTabId === tabId ||
      layout.split.secondaryTabId === tabId)
  );
}

/** The main area shows the split pair (the active tab belongs to it). */
export function isSplitVisible(layout: TabLayout): boolean {
  return layout.activeTabId !== null && isInSplit(layout, layout.activeTabId);
}

function tabOfNote(layout: TabLayout, noteId: string): Tab | undefined {
  return layout.tabs.find(tab => tab.noteId === noteId);
}

/** Most recently used tab other than `tabId`. */
function recentPartnerOf(
  layout: TabLayout,
  tabId: string | null
): string | undefined {
  const pairs = [
    ...(layout.split ? [layout.split] : []),
    ...layout.otherSplits
  ];
  const candidates = layout.recentTabIds.filter(
    id => id !== tabId && layout.tabs.some(tab => tab.id === id)
  );
  return (
    candidates.find(
      id =>
        !pairs.some(
          pair => pair.primaryTabId === id || pair.secondaryTabId === id
        )
    ) ?? candidates[0]
  );
}

/**
 * The split toggle can pair two notes: the shown note (tabbed or loose) and
 * another open tab.
 */
export function canSplit(layout: TabLayout): boolean {
  if (isSplitVisible(layout)) {
    return true;
  }
  const active = activeTab(layout);
  if (active) {
    return recentPartnerOf(layout, active.id) !== undefined;
  }
  const loose = layout.looseNoteId;
  return loose !== null && recentPartnerOf(layout, null) !== undefined;
}

/** Notes rendered as panes, left to right (empty: Home). */
export function visiblePanes(layout: TabLayout): ViewPane[] {
  const split = layout.split;
  if (split && isSplitVisible(layout)) {
    const primary = findTab(layout, split.primaryTabId);
    const secondary = findTab(layout, split.secondaryTabId);
    if (primary && secondary) {
      return [
        { noteId: primary.noteId, tabId: primary.id },
        { noteId: secondary.noteId, tabId: secondary.id }
      ];
    }
  }
  const active = activeTab(layout);
  if (active) {
    return [{ noteId: active.noteId, tabId: active.id }];
  }
  return layout.looseNoteId === null
    ? []
    : [{ noteId: layout.looseNoteId, tabId: null }];
}

export function stripItems(layout: TabLayout): StripItem[] {
  const items: StripItem[] = [];
  const splits = [
    ...(layout.split ? [layout.split] : []),
    ...layout.otherSplits
  ];
  for (const tab of layout.tabs) {
    if (splits.some(split => tab.id === split.secondaryTabId)) {
      continue;
    }
    const split = splits.find(pair => tab.id === pair.primaryTabId);
    if (split) {
      const secondary = findTab(layout, split.secondaryTabId);
      if (secondary) {
        items.push({ kind: 'pair', primary: tab, secondary });
        continue;
      }
    }
    items.push({ kind: 'tab', tab });
  }
  return items;
}

/** Index of the strip item that holds `tabId`, or `-1`. */
export function stripIndexOfTab(layout: TabLayout, tabId: string): number {
  return stripItems(layout).findIndex(item =>
    item.kind === 'tab'
      ? item.tab.id === tabId
      : item.primary.id === tabId || item.secondary.id === tabId
  );
}

function activate(layout: TabLayout, tabId: string): TabLayout {
  if (!findTab(layout, tabId)) {
    return layout;
  }
  const selectedPair = layout.otherSplits.find(
    pair => pair.primaryTabId === tabId || pair.secondaryTabId === tabId
  );
  return {
    ...layout,
    split: selectedPair ?? layout.split,
    otherSplits: selectedPair
      ? [
          ...layout.otherSplits.filter(pair => pair !== selectedPair),
          ...(layout.split ? [layout.split] : [])
        ]
      : layout.otherSplits,
    activeTabId: tabId,
    looseNoteId: null,
    recentTabIds: [tabId, ...layout.recentTabIds.filter(id => id !== tabId)]
  };
}

/** Position in `tabs` right after the active strip item (after the pair). */
function insertionIndexAfterActive(layout: TabLayout): number {
  if (layout.activeTabId === null) {
    return layout.tabs.length;
  }
  const split = layout.split;
  const anchorId =
    split && isSplitVisible(layout) ? split.secondaryTabId : layout.activeTabId;
  const index = layout.tabs.findIndex(tab => tab.id === anchorId);
  return index < 0 ? layout.tabs.length : index + 1;
}

function insertTab(
  layout: TabLayout,
  noteId: string
): { layout: TabLayout; tabId: string } {
  const tabId = tabIdOf(layout.nextTabNumber);
  const index = insertionIndexAfterActive(layout);
  const tabs = [...layout.tabs];
  tabs.splice(index, 0, { id: tabId, noteId });
  return {
    layout: { ...layout, tabs, nextTabNumber: layout.nextTabNumber + 1 },
    tabId
  };
}

function setTabNote(
  layout: TabLayout,
  tabId: string,
  noteId: string
): TabLayout {
  return {
    ...layout,
    tabs: layout.tabs.map(tab => (tab.id === tabId ? { ...tab, noteId } : tab))
  };
}

function partnerOf(split: SplitPair, tabId: string): string {
  return split.primaryTabId === tabId
    ? split.secondaryTabId
    : split.primaryTabId;
}

/**
 * Closes a tab. When it was the active tab, the pane's partner takes over,
 * else the most recently used tab; when it was the only tab, its note stays
 * in view untabbed (`keepNoteInView`) or Home shows (a deleted note).
 */
function closeTab(
  layout: TabLayout,
  tabId: string,
  keepNoteInView: boolean
): TabLayout {
  const index = layout.tabs.findIndex(tab => tab.id === tabId);
  if (index < 0) {
    return layout;
  }
  const closing = layout.tabs[index];
  const tabs = layout.tabs.filter(tab => tab.id !== tabId);
  const recentTabIds = layout.recentTabIds.filter(id => id !== tabId);
  const split = layout.split;
  const wasInSplit = isInSplit(layout, tabId);
  const next: TabLayout = {
    ...layout,
    tabs,
    recentTabIds,
    // A tab closed by the person can be reopened; a deleted note's cannot.
    closedNoteIds: keepNoteInView
      ? [
          closing.noteId,
          ...layout.closedNoteIds.filter(id => id !== closing.noteId)
        ].slice(0, MAX_CLOSED_TABS)
      : layout.closedNoteIds,
    split: wasInSplit ? null : split,
    otherSplits: layout.otherSplits.filter(
      pair => pair.primaryTabId !== tabId && pair.secondaryTabId !== tabId
    )
  };

  if (layout.activeTabId !== tabId) {
    return next;
  }
  if (tabs.length === 0) {
    return {
      ...next,
      activeTabId: null,
      looseNoteId: null
    };
  }
  const fallbackId =
    split && wasInSplit
      ? partnerOf(split, tabId)
      : (recentTabIds.find(id => tabs.some(tab => tab.id === id)) ??
        tabs[Math.min(index, tabs.length - 1)].id);
  return activate({ ...next, activeTabId: null }, fallbackId);
}

function closeTabsOfNotes(
  layout: TabLayout,
  shouldClose: (noteId: string) => boolean
): TabLayout {
  const tabsClosed = layout.tabs
    .filter(tab => shouldClose(tab.noteId))
    .reduce((current, tab) => closeTab(current, tab.id, false), layout);
  const closed = tabsClosed.closedNoteIds.some(shouldClose)
    ? {
        ...tabsClosed,
        closedNoteIds: tabsClosed.closedNoteIds.filter(id => !shouldClose(id))
      }
    : tabsClosed;
  return closed.looseNoteId !== null && shouldClose(closed.looseNoteId)
    ? { ...closed, looseNoteId: null }
    : closed;
}

/** Moves `tabId` right after `anchorId` in the strip order. */
function moveAfter(
  tabs: ReadonlyArray<Tab>,
  tabId: string,
  anchorId: string
): Tab[] {
  const moving = tabs.find(tab => tab.id === tabId);
  if (!moving) {
    return [...tabs];
  }
  const rest = tabs.filter(tab => tab.id !== tabId);
  const anchorIndex = rest.findIndex(tab => tab.id === anchorId);
  rest.splice(anchorIndex + 1, 0, moving);
  return rest;
}

function openNote(layout: TabLayout, noteId: string): TabLayout {
  const existing = tabOfNote(layout, noteId);
  if (existing) {
    // Already shown in the active tab: a no-op that keeps `lastNavigation`
    // (the second click of a double click lands here).
    return existing.id === layout.activeTabId
      ? layout
      : { ...activate(layout, existing.id), lastNavigation: null };
  }
  const active = activeTab(layout);
  if (!active) {
    const inserted = insertTab(
      { ...layout, looseNoteId: null, lastNavigation: null },
      noteId
    );
    return activate(inserted.layout, inserted.tabId);
  }
  // A pane of the visible split is never replaced: the note gets its own tab.
  if (isSplitVisible(layout) && isInSplit(layout, active.id)) {
    const inserted = insertTab({ ...layout, lastNavigation: null }, noteId);
    return activate(inserted.layout, inserted.tabId);
  }
  return {
    ...setTabNote(layout, active.id, noteId),
    lastNavigation: {
      tabId: active.id,
      previousNoteId: active.noteId,
      noteId
    }
  };
}

function openNoteInNewTab(layout: TabLayout, noteId: string): TabLayout {
  const last = layout.lastNavigation;
  const base: TabLayout = { ...layout, lastNavigation: null };
  const existing = tabOfNote(base, noteId);
  // Double click: its first click replaced the active tab's note; give that
  // tab its note back and promote this one to a new tab.
  if (
    last &&
    last.noteId === noteId &&
    existing?.id === last.tabId &&
    base.activeTabId === last.tabId &&
    !tabOfNote(base, last.previousNoteId)
  ) {
    const restored = setTabNote(base, last.tabId, last.previousNoteId);
    const inserted = insertTab(restored, noteId);
    return activate(inserted.layout, inserted.tabId);
  }
  if (existing) {
    return activate(base, existing.id);
  }
  const inserted = insertTab(base, noteId);
  return activate(inserted.layout, inserted.tabId);
}

/**
 * Pairs the shown note (on `side`) with the most recently used other tab. A
 * loose note first becomes a tab, so the pair holds two tabs.
 */
function split(layout: TabLayout, side: PaneSide): TabLayout {
  let base: TabLayout = layout;
  if (base.activeTabId === null) {
    const loose = base.looseNoteId;
    if (loose === null || !base.tabs.some(tab => tab.noteId !== loose)) {
      return layout;
    }
    const inserted = insertTab(base, loose);
    base = activate(inserted.layout, inserted.tabId);
  }
  const activeId = base.activeTabId;
  if (activeId === null) {
    return layout;
  }
  const partnerId = recentPartnerOf(base, activeId);
  if (!partnerId) {
    return layout;
  }
  return side === PANE_SIDES.start
    ? pairTabs(base, activeId, partnerId, activeId, DEFAULT_SPLIT_RATIO)
    : pairTabs(base, partnerId, activeId, activeId, DEFAULT_SPLIT_RATIO);
}

/** Side of the visible split the active tab is on (`null`: no split shown). */
export function focusedPaneSide(layout: TabLayout): PaneSide | null {
  const split = layout.split;
  if (!split || !isSplitVisible(layout)) {
    return null;
  }
  return layout.activeTabId === split.primaryTabId
    ? PANE_SIDES.start
    : PANE_SIDES.end;
}

function moveActiveTabToSide(layout: TabLayout, side: PaneSide): TabLayout {
  const current = focusedPaneSide(layout);
  if (current === null) {
    return split(layout, side);
  }
  return current === side ? layout : { ...layout, split: null };
}

function focusPaneSide(layout: TabLayout, side: PaneSide): TabLayout {
  const split = layout.split;
  if (!split || !isSplitVisible(layout)) {
    return layout;
  }
  const tabId =
    side === PANE_SIDES.start ? split.primaryTabId : split.secondaryTabId;
  return layout.activeTabId === tabId ? layout : activate(layout, tabId);
}

function activateAdjacentTab(layout: TabLayout, offset: 1 | -1): TabLayout {
  const count = layout.tabs.length;
  if (count === 0) {
    return layout;
  }
  const index = layout.tabs.findIndex(tab => tab.id === layout.activeTabId);
  const nextIndex =
    index < 0 ? (offset > 0 ? 0 : count - 1) : (index + offset + count) % count;
  const tabId = layout.tabs[nextIndex].id;
  return layout.activeTabId === tabId ? layout : activate(layout, tabId);
}

function reopenClosedTab(layout: TabLayout): TabLayout {
  const [noteId, ...rest] = layout.closedNoteIds;
  if (noteId === undefined) {
    return layout;
  }
  return openNoteInNewTab({ ...layout, closedNoteIds: rest }, noteId);
}

/** The note's tab, or a new tab for it (inserted after the active item). */
function ensureTab(
  layout: TabLayout,
  noteId: string
): { layout: TabLayout; tabId: string } {
  const existing = tabOfNote(layout, noteId);
  return existing ? { layout, tabId: existing.id } : insertTab(layout, noteId);
}

/** Pairs two tabs (left `primaryTabId`), focusing `focusTabId`. */
function pairTabs(
  layout: TabLayout,
  primaryTabId: string,
  secondaryTabId: string,
  focusTabId: string,
  ratio: number
): TabLayout {
  const otherId = focusTabId === primaryTabId ? secondaryTabId : primaryTabId;
  const previousPairs = [
    ...(layout.split ? [layout.split] : []),
    ...layout.otherSplits
  ];
  return {
    ...layout,
    tabs: moveAfter(layout.tabs, secondaryTabId, primaryTabId),
    split: { primaryTabId, secondaryTabId, ratio },
    otherSplits: previousPairs.filter(
      pair =>
        ![pair.primaryTabId, pair.secondaryTabId].some(
          id => id === primaryTabId || id === secondaryTabId
        )
    ),
    activeTabId: focusTabId,
    looseNoteId: null,
    recentTabIds: [
      focusTabId,
      otherId,
      ...layout.recentTabIds.filter(id => id !== focusTabId && id !== otherId)
    ]
  };
}

function reorderTabs(
  layout: TabLayout,
  sourceTabId: string,
  targetTabId: string,
  position: 'before' | 'after'
): TabLayout {
  const items = stripItems(layout);
  const sourceIndex = stripIndexOfTab(layout, sourceTabId);
  const targetIndex = stripIndexOfTab(layout, targetTabId);
  if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex)
    return layout;
  const [moving] = items.splice(sourceIndex, 1);
  const adjustedTarget = targetIndex - (sourceIndex < targetIndex ? 1 : 0);
  items.splice(adjustedTarget + (position === 'after' ? 1 : 0), 0, moving);
  return {
    ...layout,
    tabs: items.flatMap(item =>
      item.kind === 'tab' ? [item.tab] : [item.primary, item.secondary]
    )
  };
}

/**
 * Drop on a half of the single pane. Both notes end up as tabs (a loose
 * note is promoted; a note that already has a tab reuses it, so it never
 * opens twice). Dropping the shown note onto itself changes nothing.
 */
function dropNoteToSide(
  layout: TabLayout,
  noteId: string,
  side: PaneSide
): TabLayout {
  if (isSplitVisible(layout)) {
    return layout;
  }
  const shownNoteId = activeNoteId(layout);
  if (shownNoteId === null) {
    return openNoteInNewTab(layout, noteId);
  }
  if (shownNoteId === noteId) {
    return layout;
  }
  let base: TabLayout = layout;
  if (base.activeTabId === null) {
    const promoted = ensureTab(base, shownNoteId);
    base = activate(promoted.layout, promoted.tabId);
  }
  const shownTabId = base.activeTabId;
  if (shownTabId === null) {
    return layout;
  }
  const dropped = ensureTab(base, noteId);
  const ratio = layout.split?.ratio ?? DEFAULT_SPLIT_RATIO;
  return side === PANE_SIDES.end
    ? pairTabs(dropped.layout, shownTabId, dropped.tabId, dropped.tabId, ratio)
    : pairTabs(dropped.layout, dropped.tabId, shownTabId, dropped.tabId, ratio);
}

/**
 * Drop on a pane of the visible split. The pane's previous tab stays in the
 * strip. The note already shown in that pane is just focused; the note of
 * the other pane swaps sides (never two editors on one note).
 */
function dropNoteOnPane(
  layout: TabLayout,
  noteId: string,
  tabId: string
): TabLayout {
  const split = layout.split;
  if (!split || !isSplitVisible(layout) || !isInSplit(layout, tabId)) {
    return layout;
  }
  const target = findTab(layout, tabId);
  if (!target) {
    return layout;
  }
  if (target.noteId === noteId) {
    return layout.activeTabId === tabId ? layout : activate(layout, tabId);
  }
  const partnerId = partnerOf(split, tabId);
  const isPrimary = split.primaryTabId === tabId;
  if (findTab(layout, partnerId)?.noteId === noteId) {
    return pairTabs(
      layout,
      split.secondaryTabId,
      split.primaryTabId,
      partnerId,
      split.ratio
    );
  }
  const dropped = ensureTab(layout, noteId);
  return isPrimary
    ? pairTabs(
        dropped.layout,
        dropped.tabId,
        partnerId,
        dropped.tabId,
        split.ratio
      )
    : pairTabs(
        dropped.layout,
        partnerId,
        dropped.tabId,
        dropped.tabId,
        split.ratio
      );
}

function reduce(layout: TabLayout, action: TabLayoutAction): TabLayout {
  switch (action.type) {
    case 'openNote':
      return openNote(layout, action.noteId);
    case 'openNoteInNewTab':
      return openNoteInNewTab(layout, action.noteId);
    case 'closeTab':
      return closeTab(layout, action.tabId, true);
    case 'closeActiveTab':
      return layout.activeTabId === null
        ? layout
        : closeTab(layout, layout.activeTabId, true);
    case 'activateTab':
      return layout.activeTabId === action.tabId
        ? layout
        : activate(layout, action.tabId);
    case 'activateIndex': {
      const tab = layout.tabs[action.index];
      if (!tab) {
        return layout;
      }
      return layout.activeTabId === tab.id ? layout : activate(layout, tab.id);
    }
    case 'activateLastTab': {
      const last = layout.tabs[layout.tabs.length - 1];
      if (!last) {
        return layout;
      }
      return layout.activeTabId === last.id
        ? layout
        : activate(layout, last.id);
    }
    case 'activateAdjacentTab':
      return activateAdjacentTab(layout, action.offset);
    case 'reopenClosedTab':
      return reopenClosedTab(layout);
    case 'focusPaneSide':
      return focusPaneSide(layout, action.side);
    case 'moveActiveTabToSide':
      return moveActiveTabToSide(layout, action.side);
    case 'mergeSplits':
      return layout.split === null && layout.otherSplits.length === 0
        ? layout
        : { ...layout, split: null, otherSplits: [] };
    case 'showHome':
      return layout.activeTabId === null && layout.looseNoteId === null
        ? layout
        : { ...layout, activeTabId: null, looseNoteId: null };
    case 'toggleSplit':
      return isSplitVisible(layout)
        ? { ...layout, split: null }
        : split(layout, PANE_SIDES.start);
    case 'unsplit':
      if (action.tabId && !isInSplit(layout, action.tabId)) {
        return {
          ...layout,
          otherSplits: layout.otherSplits.filter(
            pair =>
              pair.primaryTabId !== action.tabId &&
              pair.secondaryTabId !== action.tabId
          )
        };
      }
      return layout.split ? { ...layout, split: null } : layout;
    case 'pairTabs': {
      if (
        action.sourceTabId === action.targetTabId ||
        !findTab(layout, action.sourceTabId) ||
        !findTab(layout, action.targetTabId)
      )
        return layout;
      return pairTabs(
        layout,
        action.targetTabId,
        action.sourceTabId,
        action.sourceTabId,
        DEFAULT_SPLIT_RATIO
      );
    }
    case 'reorderTabs':
      return reorderTabs(
        layout,
        action.sourceTabId,
        action.targetTabId,
        action.position
      );
    case 'setSplitRatio':
      return layout.split
        ? {
            ...layout,
            split: { ...layout.split, ratio: clampSplitRatio(action.ratio) }
          }
        : layout;
    case 'dropNoteToSide':
      return dropNoteToSide(layout, action.noteId, action.side);
    case 'dropNoteOnPane':
      return dropNoteOnPane(layout, action.noteId, action.tabId);
    case 'removeNotes': {
      const removed = new Set(action.noteIds);
      return closeTabsOfNotes(layout, noteId => removed.has(noteId));
    }
    case 'keepNotes': {
      const existing = new Set(action.noteIds);
      return closeTabsOfNotes(layout, noteId => !existing.has(noteId));
    }
  }
}

export function reduceTabLayout(
  layout: TabLayout,
  action: TabLayoutAction
): TabLayout {
  const next = reduce(layout, action);
  if (next === layout) {
    return layout;
  }
  // Only a single-click navigation may be undone by the double click that
  // follows it; anything else in between forgets it.
  return action.type === 'openNote' || next.lastNavigation === null
    ? next
    : { ...next, lastNavigation: null };
}

// ---------------------------------------------------------------------------
// Persistence (localStorage): shape validation and serialization.
// ---------------------------------------------------------------------------

export const TAB_LAYOUT_STORAGE_KEY = 'notacion.tabs';
const STORAGE_VERSION = 3;
const SINGLE_SPLIT_STORAGE_VERSION = 2;
/** Version 1 also stored empty (Home) tabs; they are dropped on restore. */
const LEGACY_STORAGE_VERSION = 1;

interface StoredTabLayout {
  version: typeof STORAGE_VERSION;
  tabs: Array<{ id: string; noteId: string }>;
  activeTabId: string | null;
  looseNoteId: string | null;
  split: SplitPair | null;
  otherSplits: SplitPair[];
  recentTabIds: string[];
}

export function serializeTabLayout(layout: TabLayout): string {
  const stored: StoredTabLayout = {
    version: STORAGE_VERSION,
    tabs: layout.tabs.map(tab => ({ id: tab.id, noteId: tab.noteId })),
    activeTabId: layout.activeTabId,
    looseNoteId: layout.activeTabId === null ? layout.looseNoteId : null,
    split: layout.split,
    otherSplits: [...layout.otherSplits],
    recentTabIds: [...layout.recentTabIds]
  };
  return JSON.stringify(stored);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

const MAX_RESTORED_TABS = 100;

function tabNumberOf(id: string): number {
  const match = /^tab-(\d+)$/.exec(id);
  return match ? Number(match[1]) : 0;
}

/**
 * Rebuilds a layout from stored JSON. Anything malformed is dropped (bad
 * entries, tabs without a note, duplicate ids, a note open twice, a split
 * that points nowhere); nothing valid at all yields the default (no tabs,
 * Home).
 */
export function parseTabLayout(raw: string | null): TabLayout {
  if (!raw) {
    return createTabLayout();
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return createTabLayout();
  }
  if (
    !isRecord(data) ||
    (data.version !== STORAGE_VERSION &&
      data.version !== SINGLE_SPLIT_STORAGE_VERSION &&
      data.version !== LEGACY_STORAGE_VERSION) ||
    !Array.isArray(data.tabs)
  ) {
    return createTabLayout();
  }

  const tabs: Tab[] = [];
  const ids = new Set<string>();
  const noteIds = new Set<string>();
  for (const entry of data.tabs.slice(0, MAX_RESTORED_TABS)) {
    if (
      !isRecord(entry) ||
      !isNonEmptyString(entry.id) ||
      !isNonEmptyString(entry.noteId) ||
      ids.has(entry.id) ||
      noteIds.has(entry.noteId)
    ) {
      continue;
    }
    ids.add(entry.id);
    noteIds.add(entry.noteId);
    tabs.push({ id: entry.id, noteId: entry.noteId });
  }

  const activeTabId =
    isNonEmptyString(data.activeTabId) && ids.has(data.activeTabId)
      ? data.activeTabId
      : null;
  const looseNoteId =
    activeTabId === null &&
    isNonEmptyString(data.looseNoteId) &&
    !noteIds.has(data.looseNoteId)
      ? data.looseNoteId
      : null;
  const storedRecent = Array.isArray(data.recentTabIds)
    ? data.recentTabIds.filter(
        (id): id is string => typeof id === 'string' && ids.has(id)
      )
    : [];
  const recentTabIds = [
    ...(activeTabId === null ? [] : [activeTabId]),
    ...storedRecent
  ].filter((id, index, all) => all.indexOf(id) === index);

  let split: SplitPair | null = null;
  const otherSplits: SplitPair[] = [];
  let orderedTabs = tabs;
  const storedSplit = data.split;
  if (
    isRecord(storedSplit) &&
    typeof storedSplit.primaryTabId === 'string' &&
    typeof storedSplit.secondaryTabId === 'string' &&
    storedSplit.primaryTabId !== storedSplit.secondaryTabId &&
    ids.has(storedSplit.primaryTabId) &&
    ids.has(storedSplit.secondaryTabId)
  ) {
    split = {
      primaryTabId: storedSplit.primaryTabId,
      secondaryTabId: storedSplit.secondaryTabId,
      ratio: clampSplitRatio(
        typeof storedSplit.ratio === 'number'
          ? storedSplit.ratio
          : DEFAULT_SPLIT_RATIO
      )
    };
    orderedTabs = moveAfter(tabs, split.secondaryTabId, split.primaryTabId);
  }

  const pairedIds = new Set(
    split ? [split.primaryTabId, split.secondaryTabId] : []
  );
  if (Array.isArray(data.otherSplits)) {
    for (const candidate of data.otherSplits.slice(0, MAX_RESTORED_TABS / 2)) {
      if (
        !isRecord(candidate) ||
        typeof candidate.primaryTabId !== 'string' ||
        typeof candidate.secondaryTabId !== 'string' ||
        candidate.primaryTabId === candidate.secondaryTabId ||
        !ids.has(candidate.primaryTabId) ||
        !ids.has(candidate.secondaryTabId) ||
        pairedIds.has(candidate.primaryTabId) ||
        pairedIds.has(candidate.secondaryTabId)
      ) {
        continue;
      }
      const pair: SplitPair = {
        primaryTabId: candidate.primaryTabId,
        secondaryTabId: candidate.secondaryTabId,
        ratio: clampSplitRatio(
          typeof candidate.ratio === 'number'
            ? candidate.ratio
            : DEFAULT_SPLIT_RATIO
        )
      };
      otherSplits.push(pair);
      pairedIds.add(pair.primaryTabId);
      pairedIds.add(pair.secondaryTabId);
      orderedTabs = moveAfter(
        orderedTabs,
        pair.secondaryTabId,
        pair.primaryTabId
      );
    }
  }

  const restored: TabLayout = {
    tabs: orderedTabs,
    activeTabId,
    looseNoteId,
    split,
    otherSplits,
    recentTabIds,
    nextTabNumber: Math.max(0, ...tabs.map(tab => tabNumberOf(tab.id))) + 1,
    lastNavigation: null,
    closedNoteIds: []
  };
  return looseNoteId === null ? restored : openNote(restored, looseNoteId);
}

export function readTabLayout(
  storage: Pick<Storage, 'getItem'> | null
): TabLayout {
  try {
    return parseTabLayout(storage?.getItem(TAB_LAYOUT_STORAGE_KEY) ?? null);
  } catch {
    return createTabLayout();
  }
}

export function writeTabLayout(
  storage: Pick<Storage, 'setItem'> | null,
  layout: TabLayout
): void {
  try {
    storage?.setItem(TAB_LAYOUT_STORAGE_KEY, serializeTabLayout(layout));
  } catch {
    // Storage can be unavailable (private mode, quota); tabs stay in memory.
  }
}
