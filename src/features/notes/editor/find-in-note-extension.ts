import {
  EditorSelection,
  Prec,
  StateEffect,
  StateField
} from '@codemirror/state';
import type {
  EditorState,
  Extension,
  Range,
  Text,
  Transaction
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  showPanel
} from '@codemirror/view';
import type { DecorationSet, Panel, ViewUpdate } from '@codemirror/view';
import { findMatches, foldText } from './find-matches';
import type { FoldedText, MatchRange } from './find-matches';
import {
  SCROLL_STRATEGIES,
  firstMatchEndingAfter,
  matchIndexFrom,
  scrollStrategyFor,
  stepMatchIndex
} from './find-navigation';
import type { FindDirection, VerticalBounds } from './find-navigation';
import { livePreviewReveal } from './live-preview-extension';

/**
 * Find in the open note: a CodeMirror panel above the text whose empty host
 * element the React `FindBar` molecule fills through a portal (like the
 * selection toolbar). This module owns the find state, the match highlights
 * and the navigation commands; the field, buttons and copy live in React.
 *
 * The matches are computed once per query or document change (the folded
 * document is reused while only the query changes) and only the visible ones
 * are decorated. The active match is also handed to the live preview as a
 * reveal range, so hidden Markdown syntax, an image or a table never covers it
 * while the find field has focus.
 */

export interface FindState {
  readonly isOpen: boolean;
  /** Kept after closing, so reopening offers the last search. */
  readonly query: string;
  readonly matches: ReadonlyArray<MatchRange>;
  /** Index into `matches`; `null` only when there are none. */
  readonly activeIndex: number | null;
  /** Where a new query starts looking: the search start or last visited match. */
  readonly anchor: number;
  /** The folded document, reused while only the query changes. */
  readonly folded: FoldedText | null;
}

const NO_MATCHES: ReadonlyArray<MatchRange> = [];

const CLOSED: FindState = {
  isOpen: false,
  query: '',
  matches: NO_MATCHES,
  activeIndex: null,
  anchor: 0,
  folded: null
};

/** Opens find; `query` `null` keeps the last query. */
export const openFindEffect = StateEffect.define<{ query: string | null }>();
export const closeFindEffect = StateEffect.define<null>();
export const setFindQueryEffect = StateEffect.define<string>();
/**
 * Makes a match active. Navigation moves the anchor to it (the next query
 * searches from there); showing a query's first match does not.
 */
export const selectFindMatchEffect = StateEffect.define<{
  index: number;
  movesAnchor: boolean;
}>();

function withQuery(value: FindState, doc: Text, query: string): FindState {
  if (query === '') {
    return { ...value, query, matches: NO_MATCHES, activeIndex: null };
  }
  const folded = value.folded ?? foldText(doc.toString());
  const matches = findMatches(folded, query);
  return {
    ...value,
    query,
    folded,
    matches,
    activeIndex: matchIndexFrom(matches, value.anchor)
  };
}

/** Maps the find state through an edit: same query, active match kept. */
function mapThroughEdit(value: FindState, transaction: Transaction): FindState {
  const { changes } = transaction;
  const active =
    value.activeIndex === null ? null : value.matches[value.activeIndex];
  const anchor = changes.mapPos(value.anchor);
  const moved = { ...value, anchor, folded: null };
  if (value.query === '') {
    return moved;
  }
  const next = withQuery(moved, transaction.state.doc, value.query);
  // Look the active match up again from its mapped start: it stays active
  // while it still matches, otherwise the next one takes over.
  return active
    ? {
        ...next,
        activeIndex: matchIndexFrom(
          next.matches,
          changes.mapPos(active.from, 1)
        )
      }
    : next;
}

function isFindTransaction(transaction: Transaction): boolean {
  return transaction.effects.some(
    effect =>
      effect.is(openFindEffect) ||
      effect.is(closeFindEffect) ||
      effect.is(setFindQueryEffect) ||
      effect.is(selectFindMatchEffect)
  );
}

const findField = StateField.define<FindState>({
  create: () => CLOSED,
  update: (value, transaction) => {
    let next = value;
    if (next.isOpen && transaction.docChanged) {
      next = mapThroughEdit(next, transaction);
    }
    // The caret moved by the user: the next query searches from there.
    const caret = transaction.state.selection.main.from;
    if (
      next.isOpen &&
      transaction.selection &&
      caret !== next.anchor &&
      !isFindTransaction(transaction)
    ) {
      next = { ...next, anchor: caret };
    }
    for (const effect of transaction.effects) {
      if (effect.is(openFindEffect)) {
        next = withQuery(
          {
            ...next,
            isOpen: true,
            anchor: caret,
            folded: next.isOpen ? next.folded : null
          },
          transaction.state.doc,
          effect.value.query ?? next.query
        );
      } else if (effect.is(closeFindEffect)) {
        next = { ...CLOSED, query: next.query };
      } else if (effect.is(setFindQueryEffect) && next.isOpen) {
        next = withQuery(next, transaction.state.doc, effect.value);
      } else if (effect.is(selectFindMatchEffect) && next.isOpen) {
        const match = next.matches[effect.value.index];
        if (match) {
          next = {
            ...next,
            activeIndex: effect.value.index,
            anchor: effect.value.movesAnchor ? match.from : next.anchor
          };
        }
      }
    }
    return next;
  }
});

/** The find state (closed when the extension is not installed). */
export function findStateOf(state: EditorState): FindState {
  return state.field(findField, false) ?? CLOSED;
}

export function activeFindMatch(value: FindState): MatchRange | null {
  return value.activeIndex === null
    ? null
    : (value.matches[value.activeIndex] ?? null);
}

/** Text to search for on open: a non-empty selection on a single line. */
export function findPrefill(state: EditorState): string | null {
  const { main } = state.selection;
  if (main.empty) {
    return null;
  }
  const { doc } = state;
  if (doc.lineAt(main.from).number !== doc.lineAt(main.to).number) {
    return null;
  }
  return state.sliceDoc(main.from, main.to);
}

/** Extra space kept around a match scrolled into view (px). */
const SCROLL_MARGIN = 48;

/** The part of the screen where the editor's text can be seen. */
function visibleBounds(view: EditorView): VerticalBounds {
  const ownerWindow = view.dom.ownerDocument.defaultView;
  if (!ownerWindow) {
    return { top: 0, bottom: Number.POSITIVE_INFINITY };
  }
  let top = 0;
  let bottom = ownerWindow.innerHeight;
  // Every clipping ancestor (the workspace scroller, the app shell) narrows it.
  for (
    let element: HTMLElement | null = view.scrollDOM;
    element;
    element = element.parentElement
  ) {
    if (ownerWindow.getComputedStyle(element).overflowY !== 'visible') {
      const rect = element.getBoundingClientRect();
      top = Math.max(top, rect.top);
      bottom = Math.min(bottom, rect.bottom);
    }
  }
  // The sticky find bar covers the top of the text.
  const panels = view.dom.querySelector('.cm-panels-top');
  if (panels) {
    top = Math.max(top, panels.getBoundingClientRect().bottom);
  }
  return { top, bottom };
}

function matchRect(view: EditorView, match: MatchRange): VerticalBounds | null {
  const start = view.coordsAtPos(match.from, 1);
  const end = view.coordsAtPos(match.to, -1);
  return start && end
    ? {
        top: Math.min(start.top, end.top),
        bottom: Math.max(start.bottom, end.bottom)
      }
    : null;
}

/** Scrolls only when needed: nearest when partly visible, centered when off-screen. */
function scrollMatchIntoView(view: EditorView, match: MatchRange) {
  const strategy = scrollStrategyFor(
    matchRect(view, match),
    visibleBounds(view)
  );
  if (strategy === SCROLL_STRATEGIES.none) {
    return;
  }
  view.dispatch({
    effects: EditorView.scrollIntoView(
      EditorSelection.range(match.from, match.to),
      { y: strategy, yMargin: SCROLL_MARGIN }
    )
  });
}

/**
 * Selects the match at `index` and scrolls it into view. Dispatching a
 * selection never moves focus, so the find field keeps it.
 */
function showMatch(view: EditorView, index: number, movesAnchor: boolean) {
  const match = findStateOf(view.state).matches[index];
  if (!match) {
    return;
  }
  view.dispatch({
    selection: EditorSelection.single(match.from, match.to),
    effects: selectFindMatchEffect.of({ index, movesAnchor })
  });
  scrollMatchIntoView(view, match);
}

function showActiveMatch(view: EditorView) {
  const { activeIndex } = findStateOf(view.state);
  if (activeIndex !== null) {
    showMatch(view, activeIndex, false);
  }
}

/** The nearest scrolling ancestor of the editor (the workspace scroller). */
function scrollParentOf(view: EditorView): HTMLElement | null {
  const ownerWindow = view.dom.ownerDocument.defaultView;
  for (
    let element = view.dom.parentElement;
    element && ownerWindow;
    element = element.parentElement
  ) {
    const { overflowY } = ownerWindow.getComputedStyle(element);
    if (overflowY === 'auto' || overflowY === 'scroll') {
      return element;
    }
  }
  return null;
}

/**
 * Runs `toggle` (which adds or removes the bar above the text) without moving
 * the text on screen while the editor's top is scrolled out of view: the
 * sticky bar then overlays the text instead of pushing it down. At the top of
 * the note the bar takes its place in the flow, under the title.
 */
function keepTextInPlace(view: EditorView, toggle: () => void) {
  const scroller = scrollParentOf(view);
  const isEditorTopHidden =
    scroller !== null &&
    view.dom.getBoundingClientRect().top < scroller.getBoundingClientRect().top;
  const textTop = view.contentDOM.getBoundingClientRect().top;
  toggle();
  if (scroller && isEditorTopHidden) {
    scroller.scrollTop += view.contentDOM.getBoundingClientRect().top - textTop;
  }
}

/**
 * Opens find (no-op when it is open). A single-line selection becomes the
 * query; otherwise the last query is kept. The first match at or after the
 * caret becomes active and selected.
 */
export function openFindPanel(view: EditorView): boolean {
  if (!view.state.field(findField, false)) {
    return false;
  }
  if (findStateOf(view.state).isOpen) {
    return true;
  }
  const query = findPrefill(view.state);
  keepTextInPlace(view, () =>
    view.dispatch({ effects: openFindEffect.of({ query }) })
  );
  showActiveMatch(view);
  return true;
}

/** Closes find, leaving the active match selected. */
export function closeFindPanel(view: EditorView): boolean {
  const value = findStateOf(view.state);
  if (!value.isOpen) {
    return false;
  }
  const active = activeFindMatch(value);
  keepTextInPlace(view, () =>
    view.dispatch({
      effects: closeFindEffect.of(null),
      selection: active
        ? EditorSelection.single(active.from, active.to)
        : undefined
    })
  );
  return true;
}

/** Searches for `query` from the anchor and shows its first match. */
export function updateFindQuery(view: EditorView, query: string): void {
  if (!findStateOf(view.state).isOpen) {
    return;
  }
  view.dispatch({ effects: setFindQueryEffect.of(query) });
  showActiveMatch(view);
}

/** Moves to the next or previous match, wrapping around at both ends. */
export function goToMatch(view: EditorView, direction: FindDirection): boolean {
  const value = findStateOf(view.state);
  if (!value.isOpen) {
    return false;
  }
  const { from, to } = view.state.selection.main;
  const index = stepMatchIndex(value.matches, { from, to }, direction);
  if (index === null) {
    return false;
  }
  showMatch(view, index, true);
  return true;
}

/** What the find bar shows. */
export interface FindSummary {
  query: string;
  matchCount: number;
  /** 0-based active match; `null` when there are none. */
  activeIndex: number | null;
}

/** Panel host plus what to show; `summary` is `null` when the panel is removed. */
export interface FindPanelChange {
  host: HTMLElement;
  summary: FindSummary | null;
}

export interface FindInNoteRuntime {
  onFindPanelChange: (change: FindPanelChange) => void;
}

const FIND_PANEL_CLASS = 'cm-find-panel';
const MATCH_CLASS = 'cm-find-match';
const ACTIVE_MATCH_CLASS = 'cm-find-match cm-find-match-active';

function summaryOf(value: FindState): FindSummary {
  return {
    query: value.query,
    matchCount: value.matches.length,
    activeIndex: value.activeIndex
  };
}

function sameSummary(a: FindSummary, b: FindSummary): boolean {
  return (
    a.query === b.query &&
    a.matchCount === b.matchCount &&
    a.activeIndex === b.activeIndex
  );
}

const matchMark = Decoration.mark({ class: MATCH_CLASS });
const activeMatchMark = Decoration.mark({ class: ACTIVE_MATCH_CLASS });

/** Marks the matches inside the visible ranges only. */
function buildMatchDecorations(view: EditorView): DecorationSet {
  const value = findStateOf(view.state);
  if (!value.isOpen || value.matches.length === 0) {
    return Decoration.none;
  }
  const { matches, activeIndex } = value;
  const ranges: Range<Decoration>[] = [];
  let index = 0;
  for (const visible of view.visibleRanges) {
    index = Math.max(index, firstMatchEndingAfter(matches, visible.from));
    for (
      ;
      index < matches.length && matches[index].from < visible.to;
      index += 1
    ) {
      const match = matches[index];
      ranges.push(
        (index === activeIndex ? activeMatchMark : matchMark).range(
          match.from,
          match.to
        )
      );
    }
  }
  return Decoration.set(ranges);
}

/**
 * Higher precedence makes the match marks the innermost spans, so their
 * background paints over inline code and `==highlight==` backgrounds.
 */
const matchHighlighter = Prec.high(
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildMatchDecorations(view);
      }

      update(update: ViewUpdate) {
        if (
          update.viewportChanged ||
          update.state.field(findField) !== update.startState.field(findField)
        ) {
          this.decorations = buildMatchDecorations(update.view);
        }
      }
    },
    { decorations: plugin => plugin.decorations }
  )
);

/** The active match stays visible in live preview (see `livePreviewReveal`). */
const revealActiveMatch = livePreviewReveal.compute([findField], state => {
  const value = findStateOf(state);
  const active = value.isOpen ? activeFindMatch(value) : null;
  return active ? [{ from: active.from, to: active.to }] : [];
});

/**
 * Find in note for `runtime`. One `create` function per extension, so the
 * panel (and the React field inside it) survives every state change while
 * find stays open.
 */
export function findInNote(runtime: FindInNoteRuntime): Extension {
  function create(view: EditorView): Panel {
    const host = document.createElement('div');
    host.className = FIND_PANEL_CLASS;
    let shown: FindSummary | null = null;
    const notify = (state: EditorState) => {
      const summary = summaryOf(findStateOf(state));
      if (shown && sameSummary(shown, summary)) {
        return;
      }
      shown = summary;
      runtime.onFindPanelChange({ host, summary });
    };
    return {
      dom: host,
      top: true,
      mount: () => notify(view.state),
      update: update => notify(update.state),
      destroy: () => runtime.onFindPanelChange({ host, summary: null })
    };
  }

  return [
    findField,
    showPanel.compute([findField], state =>
      findStateOf(state).isOpen ? create : null
    ),
    matchHighlighter,
    revealActiveMatch
  ];
}
