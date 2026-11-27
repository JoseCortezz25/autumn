import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import {
  NodeSelection,
  Plugin,
  PluginKey,
  TextSelection
} from '@tiptap/pm/state';
import type { EditorState, Selection, Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import type { FindSummary } from '../../editor/find-in-note-extension';
import type { MatchRange } from '../../editor/find-matches';
import {
  FIND_DIRECTIONS,
  SCROLL_STRATEGIES,
  matchIndexFrom,
  scrollStrategyFor,
  stepMatchIndex
} from '../../editor/find-navigation';
import type {
  FindDirection,
  ScrollStrategy,
  VerticalBounds
} from '../../editor/find-navigation';
import {
  FIND_SEGMENT_KINDS,
  buildFindIndex,
  findIndexMatches,
  findOffsetOf,
  findTargetOf
} from '../find-in-blocks';
import type { FindIndex, FindTarget } from '../find-in-blocks';
import type { BlockEditorRuntime } from './block-editor-runtime';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './block-editor-runtime';

/**
 * Find in the open note (`⌘F`) for the block editor, with the Live editor's
 * behaviour: the `FindBar` molecule (rendered by the editor component) drives
 * these commands; this plugin owns the find state, tints every match (the
 * active one stronger and ringed), selects and scrolls to the active match,
 * and keeps it while the note is edited. What is searched is described in
 * `find-in-blocks.ts`.
 */

interface FindState {
  readonly isOpen: boolean;
  /** Kept after closing, so reopening offers the last search. */
  readonly query: string;
  readonly index: FindIndex | null;
  readonly matches: ReadonlyArray<MatchRange>;
  /** Index into `matches`; `null` only when there are none. */
  readonly activeIndex: number | null;
  /** Where a new query starts looking: the caret or the last visited match. */
  readonly anchor: number;
}

const NO_MATCHES: ReadonlyArray<MatchRange> = [];

const CLOSED: FindState = {
  isOpen: false,
  query: '',
  index: null,
  matches: NO_MATCHES,
  activeIndex: null,
  anchor: 0
};

type FindMeta =
  | { type: 'open'; query: string | null }
  | { type: 'close' }
  | { type: 'query'; query: string }
  | { type: 'select'; index: number; movesAnchor: boolean };

export const findInNoteKey = new PluginKey<FindState>('findInNote');

const MATCH_CLASS = 'cm-find-match';
const ACTIVE_MATCH_CLASS = 'cm-find-match cm-find-match-active';

function withQuery(
  value: FindState,
  doc: ProseMirrorNode,
  query: string
): FindState {
  if (query === '') {
    return { ...value, query, matches: NO_MATCHES, activeIndex: null };
  }
  const index = value.index ?? buildFindIndex(doc);
  const matches = findIndexMatches(index, query);
  return {
    ...value,
    query,
    index,
    matches,
    activeIndex: matchIndexFrom(matches, findOffsetOf(index, value.anchor))
  };
}

/** Same query after an edit; the active match stays active while it matches. */
function mapThroughEdit(value: FindState, transaction: Transaction): FindState {
  const active =
    value.index && value.activeIndex !== null
      ? findTargetOf(value.index, value.matches[value.activeIndex])
      : null;
  const moved: FindState = {
    ...value,
    anchor: transaction.mapping.map(value.anchor),
    index: null
  };
  if (value.query === '') {
    return moved;
  }
  const next = withQuery(moved, transaction.doc, value.query);
  if (!active || !next.index) {
    return next;
  }
  return {
    ...next,
    activeIndex: matchIndexFrom(
      next.matches,
      findOffsetOf(next.index, transaction.mapping.map(active.from, 1))
    )
  };
}

function applyFind(
  transaction: Transaction,
  value: FindState,
  _oldState: EditorState,
  state: EditorState
): FindState {
  const meta = transaction.getMeta(findInNoteKey) as FindMeta | undefined;
  let next = value;
  if (next.isOpen && transaction.docChanged) {
    next = mapThroughEdit(next, transaction);
  }
  if (next.isOpen && !meta && transaction.selectionSet) {
    next = { ...next, anchor: state.selection.from };
  }
  switch (meta?.type) {
    case 'open':
      return withQuery(
        {
          ...next,
          isOpen: true,
          anchor: state.selection.from,
          index: next.isOpen ? next.index : null
        },
        state.doc,
        meta.query ?? next.query
      );
    case 'close':
      return { ...CLOSED, query: next.query };
    case 'query':
      return next.isOpen ? withQuery(next, state.doc, meta.query) : next;
    case 'select': {
      const target =
        next.index && next.matches[meta.index]
          ? findTargetOf(next.index, next.matches[meta.index])
          : null;
      return target
        ? {
            ...next,
            activeIndex: meta.index,
            anchor: meta.movesAnchor ? target.from : next.anchor
          }
        : next;
    }
    default:
      return next;
  }
}

export function findStateOf(state: EditorState): FindState {
  return findInNoteKey.getState(state) ?? CLOSED;
}

function activeTarget(value: FindState): FindTarget | null {
  return value.index && value.activeIndex !== null
    ? findTargetOf(value.index, value.matches[value.activeIndex])
    : null;
}

export function findSummaryOf(state: EditorState): FindSummary | null {
  const value = findStateOf(state);
  return value.isOpen
    ? {
        query: value.query,
        matchCount: value.matches.length,
        activeIndex: value.activeIndex
      }
    : null;
}

/** The selection that shows a match: its text, or the node holding it. */
function selectionFor(doc: ProseMirrorNode, target: FindTarget): Selection {
  switch (target.segment.kind) {
    case FIND_SEGMENT_KINDS.atom:
    case FIND_SEGMENT_KINDS.cell:
      return NodeSelection.create(doc, target.from);
    default:
      return TextSelection.create(doc, target.from, target.to);
  }
}

/** Text to search for on open: a non-empty selection inside one block. */
export function findPrefill(state: EditorState): string | null {
  const { selection } = state;
  if (
    selection.empty ||
    !(selection instanceof TextSelection) ||
    !selection.$from.sameParent(selection.$to)
  ) {
    return null;
  }
  return state.doc.textBetween(selection.from, selection.to);
}

/** The URL of the active link match, shown after the link text. */
function urlReveal(target: FindTarget, url: string): HTMLElement {
  const reveal = document.createElement('span');
  reveal.className = 'block-editor__find-reveal';
  const match = document.createElement('span');
  match.className = ACTIVE_MATCH_CLASS;
  match.textContent = url.slice(target.offset, target.offset + target.length);
  reveal.append(
    '(',
    url.slice(0, target.offset),
    match,
    url.slice(target.offset + target.length),
    ')'
  );
  return reveal;
}

/** Cells of a table holding matches, for its node view. */
export interface FindCellMatch {
  row: number;
  column: number;
  offset: number;
  length: number;
  isActive: boolean;
}

function buildDecorations(state: EditorState): DecorationSet {
  const value = findStateOf(state);
  if (!value.isOpen || !value.index || value.matches.length === 0) {
    return DecorationSet.empty;
  }
  const decorations: Decoration[] = [];
  const nodeClasses = new Map<number, { to: number; isActive: boolean }>();
  const cells = new Map<number, { to: number; matches: FindCellMatch[] }>();
  value.matches.forEach((match, matchIndex) => {
    const target = value.index ? findTargetOf(value.index, match) : null;
    if (!target) {
      return;
    }
    const isActive = matchIndex === value.activeIndex;
    const { segment } = target;
    switch (segment.kind) {
      case FIND_SEGMENT_KINDS.text:
        decorations.push(
          Decoration.inline(target.from, target.to, {
            class: isActive ? ACTIVE_MATCH_CLASS : MATCH_CLASS
          })
        );
        break;
      case FIND_SEGMENT_KINDS.atom: {
        const known = nodeClasses.get(target.from);
        nodeClasses.set(target.from, {
          to: target.to,
          isActive: isActive || Boolean(known?.isActive)
        });
        break;
      }
      case FIND_SEGMENT_KINDS.cell: {
        const entry = cells.get(target.from) ?? { to: target.to, matches: [] };
        entry.matches.push({
          row: segment.row ?? 0,
          column: segment.column ?? 0,
          offset: target.offset,
          length: target.length,
          isActive
        });
        cells.set(target.from, entry);
        break;
      }
      case FIND_SEGMENT_KINDS.linkUrl:
        if (isActive) {
          const url = value.index?.text.slice(segment.start, segment.end) ?? '';
          decorations.push(
            Decoration.widget(target.to, () => urlReveal(target, url), {
              side: 1,
              key: `find-url-${target.from}-${target.offset}-${url}`,
              ignoreSelection: true
            })
          );
        }
        break;
    }
  });
  for (const [from, { to, isActive }] of nodeClasses) {
    decorations.push(
      Decoration.node(from, to, {
        class: isActive ? ACTIVE_MATCH_CLASS : MATCH_CLASS
      })
    );
  }
  for (const [from, { to, matches }] of cells) {
    decorations.push(Decoration.node(from, to, {}, { findCells: matches }));
  }
  return DecorationSet.create(state.doc, decorations);
}

/** The find matches a table node view must show (from its decorations). */
export function findCellsOf(
  decorations: ReadonlyArray<Decoration>
): FindCellMatch[] {
  const cells: FindCellMatch[] = [];
  for (const decoration of decorations) {
    const spec: unknown = decoration.spec;
    if (spec && typeof spec === 'object' && 'findCells' in spec) {
      const list: unknown = spec.findCells;
      if (Array.isArray(list)) {
        cells.push(...(list as FindCellMatch[]));
      }
    }
  }
  return cells;
}

/* ------------------------------------------------------------------ */
/* Scrolling                                                           */
/* ------------------------------------------------------------------ */

/** Extra space kept around a match scrolled into view (px). */
const SCROLL_MARGIN = 48;

/** The sticky find bar above the text (rendered by the editor component). */
const FIND_BAR_SELECTOR = '.block-editor__find';

function scrollParentOf(element: HTMLElement): HTMLElement | null {
  const ownerWindow = element.ownerDocument.defaultView;
  for (
    let current = element.parentElement;
    current && ownerWindow;
    current = current.parentElement
  ) {
    const { overflowY } = ownerWindow.getComputedStyle(current);
    if (overflowY === 'auto' || overflowY === 'scroll') {
      return current;
    }
  }
  return null;
}

/** The part of the screen where the note text can be seen. */
function visibleBounds(view: EditorView): VerticalBounds {
  const ownerWindow = view.dom.ownerDocument.defaultView;
  if (!ownerWindow) {
    return { top: 0, bottom: Number.POSITIVE_INFINITY };
  }
  let top = 0;
  let bottom = ownerWindow.innerHeight;
  for (
    let element: HTMLElement | null = view.dom;
    element;
    element = element.parentElement
  ) {
    if (ownerWindow.getComputedStyle(element).overflowY !== 'visible') {
      const rect = element.getBoundingClientRect();
      top = Math.max(top, rect.top);
      bottom = Math.min(bottom, rect.bottom);
    }
  }
  const bar = view.dom
    .closest('.block-editor')
    ?.querySelector(FIND_BAR_SELECTOR);
  if (bar) {
    top = Math.max(top, bar.getBoundingClientRect().bottom);
  }
  return { top, bottom };
}

function cellElement(view: EditorView, target: FindTarget): HTMLElement | null {
  const table = view.nodeDOM(target.from);
  if (!(table instanceof HTMLElement)) {
    return null;
  }
  const row = table.querySelectorAll('tr')[target.segment.row ?? 0];
  const cell = row?.children[target.segment.column ?? 0];
  return cell instanceof HTMLElement ? cell : null;
}

function targetRect(
  view: EditorView,
  target: FindTarget
): VerticalBounds | null {
  try {
    if (target.segment.kind === FIND_SEGMENT_KINDS.cell) {
      return cellElement(view, target)?.getBoundingClientRect() ?? null;
    }
    if (target.segment.kind === FIND_SEGMENT_KINDS.atom) {
      const node = view.nodeDOM(target.from);
      return node instanceof HTMLElement ? node.getBoundingClientRect() : null;
    }
    const start = view.coordsAtPos(target.from, 1);
    const end = view.coordsAtPos(target.to, -1);
    const rect = {
      top: Math.min(start.top, end.top),
      bottom: Math.max(start.bottom, end.bottom)
    };
    return rect.bottom > rect.top ? rect : null;
  } catch {
    return null;
  }
}

function scrollBy(
  view: EditorView,
  rect: VerticalBounds,
  visible: VerticalBounds,
  strategy: ScrollStrategy
): void {
  const scroller = scrollParentOf(view.dom);
  if (!scroller) {
    return;
  }
  if (strategy === SCROLL_STRATEGIES.center) {
    scroller.scrollTop +=
      (rect.top + rect.bottom) / 2 - (visible.top + visible.bottom) / 2;
  } else if (rect.top < visible.top + SCROLL_MARGIN) {
    scroller.scrollTop -= visible.top + SCROLL_MARGIN - rect.top;
  } else if (rect.bottom > visible.bottom - SCROLL_MARGIN) {
    scroller.scrollTop += rect.bottom - (visible.bottom - SCROLL_MARGIN);
  }
}

/** Scrolls only when needed: nearest when partly visible, centered when off-screen. */
function scrollTargetIntoView(view: EditorView, target: FindTarget): void {
  const rect = targetRect(view, target);
  const visible = visibleBounds(view);
  const strategy = scrollStrategyFor(rect, visible);
  if (strategy === SCROLL_STRATEGIES.none) {
    return;
  }
  if (!rect) {
    view.dispatch(
      view.state.tr.setSelection(view.state.selection).scrollIntoView()
    );
    return;
  }
  scrollBy(view, rect, visible, strategy);
}

/* ------------------------------------------------------------------ */
/* Commands                                                            */
/* ------------------------------------------------------------------ */

function dispatchMeta(view: EditorView, meta: FindMeta): void {
  view.dispatch(view.state.tr.setMeta(findInNoteKey, meta));
}

/**
 * Makes match `index` active, selects it and scrolls it into view. A
 * selection set while the find field has focus never moves focus.
 */
function showMatch(
  view: EditorView,
  index: number,
  movesAnchor: boolean
): void {
  const value = findStateOf(view.state);
  const match = value.matches[index];
  const target = match && value.index ? findTargetOf(value.index, match) : null;
  if (!target) {
    return;
  }
  const meta: FindMeta = { type: 'select', index, movesAnchor };
  view.dispatch(
    view.state.tr
      .setSelection(selectionFor(view.state.doc, target))
      .setMeta(findInNoteKey, meta)
  );
  scrollTargetIntoView(view, target);
}

function showActiveMatch(view: EditorView): void {
  const { activeIndex } = findStateOf(view.state);
  if (activeIndex !== null) {
    showMatch(view, activeIndex, false);
  }
}

/**
 * Opens find (no-op when open). A selection inside one block becomes the
 * query; otherwise the last query is kept. The first match at or after the
 * caret becomes active and selected.
 */
export function openFindInBlocks(view: EditorView): boolean {
  if (!findInNoteKey.getState(view.state)) {
    return false;
  }
  if (findStateOf(view.state).isOpen) {
    return true;
  }
  dispatchMeta(view, { type: 'open', query: findPrefill(view.state) });
  showActiveMatch(view);
  return true;
}

/** Closes find, leaving the active match selected. */
export function closeFindInBlocks(view: EditorView): boolean {
  const value = findStateOf(view.state);
  if (!value.isOpen) {
    return false;
  }
  const target = activeTarget(value);
  const meta: FindMeta = { type: 'close' };
  const transaction = view.state.tr.setMeta(findInNoteKey, meta);
  if (target) {
    transaction.setSelection(selectionFor(view.state.doc, target));
  }
  view.dispatch(transaction);
  return true;
}

/** Searches for `query` from the anchor and shows its first match. */
export function setFindQuery(view: EditorView, query: string): void {
  if (!findStateOf(view.state).isOpen) {
    return;
  }
  dispatchMeta(view, { type: 'query', query });
  showActiveMatch(view);
}

/**
 * Moves to the next or previous match, wrapping at both ends. From the
 * shown match it walks the list; after the caret moved, it searches from
 * the caret (Live's `stepMatchIndex`).
 */
export function stepFind(view: EditorView, direction: FindDirection): boolean {
  const value = findStateOf(view.state);
  const { index } = value;
  if (!value.isOpen || !index || value.matches.length === 0) {
    return false;
  }
  const count = value.matches.length;
  const target = activeTarget(value);
  const isShown =
    target !== null &&
    view.state.selection.eq(selectionFor(view.state.doc, target));
  let next: number | null;
  if (isShown && value.activeIndex !== null) {
    next =
      (value.activeIndex +
        (direction === FIND_DIRECTIONS.next ? 1 : count - 1)) %
      count;
  } else {
    const { from, to } = view.state.selection;
    next = stepMatchIndex(
      value.matches,
      { from: findOffsetOf(index, from), to: findOffsetOf(index, to) },
      direction
    );
  }
  if (next === null) {
    return false;
  }
  showMatch(view, next, true);
  return true;
}

/** Find in note for the block editor; `runtime.onFindChange` hears its summary. */
export const FindInNote = Extension.create<{ runtime: BlockEditorRuntime }>({
  name: 'findInNote',

  addOptions() {
    return { runtime: HEADLESS_BLOCK_EDITOR_RUNTIME };
  },

  addProseMirrorPlugins() {
    const { runtime } = this.options;
    return [
      new Plugin<FindState>({
        key: findInNoteKey,
        state: {
          init: () => CLOSED,
          apply: applyFind
        },
        props: {
          decorations: buildDecorations
        },
        view: () => {
          let shown: string | null = 'closed';
          const notify = (state: EditorState) => {
            const summary = findSummaryOf(state);
            const key = JSON.stringify(summary);
            if (key !== shown) {
              shown = key;
              runtime.onFindChange(summary);
            }
          };
          return {
            update: view => notify(view.state),
            destroy: () => runtime.onFindChange(null)
          };
        }
      })
    ];
  }
});
