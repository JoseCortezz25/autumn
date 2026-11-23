import { describe, expect, it } from 'vitest';
import { EditorSelection, EditorState } from '@codemirror/state';
import type { TransactionSpec } from '@codemirror/state';
import {
  activeFindMatch,
  closeFindEffect,
  findInNote,
  findPrefill,
  findStateOf,
  openFindEffect,
  selectFindMatchEffect,
  setFindQueryEffect
} from './find-in-note-extension';
import { livePreviewReveal } from './live-preview-extension';

const DOC = 'Canción uno.\nOtra canción, dos.\nLa CANCION final.';

function stateOf(doc: string, selection?: EditorSelection): EditorState {
  return EditorState.create({
    doc,
    selection,
    extensions: [
      EditorState.lineSeparator.of('\n'),
      findInNote({ onFindPanelChange: () => undefined })
    ]
  });
}

function apply(state: EditorState, ...specs: TransactionSpec[]): EditorState {
  return specs.reduce((current, spec) => current.update(spec).state, state);
}

function open(state: EditorState, query: string | null = null) {
  return apply(state, { effects: openFindEffect.of({ query }) });
}

function search(state: EditorState, query: string) {
  return apply(state, { effects: setFindQueryEffect.of(query) });
}

/** The document text of the active match. */
function activeText(state: EditorState): string | null {
  const match = activeFindMatch(findStateOf(state));
  return match ? state.sliceDoc(match.from, match.to) : null;
}

describe('find state', () => {
  it('starts closed and opens with an empty query', () => {
    const closed = stateOf(DOC);
    expect(findStateOf(closed).isOpen).toBe(false);
    const opened = open(closed);
    expect(findStateOf(opened)).toMatchObject({
      isOpen: true,
      query: '',
      matches: [],
      activeIndex: null
    });
  });

  it('finds every match, accents and case ignored, from the caret', () => {
    const caretInLineTwo = EditorSelection.single(DOC.indexOf('Otra'));
    const state = search(open(stateOf(DOC, caretInLineTwo)), 'cancion');
    const value = findStateOf(state);
    expect(value.matches.map(m => state.sliceDoc(m.from, m.to))).toEqual([
      'Canción',
      'canción',
      'CANCION'
    ]);
    // The first match at or after the caret is active.
    expect(value.activeIndex).toBe(1);
  });

  it('wraps to the first match when none follows the anchor', () => {
    const atEnd = EditorSelection.single(DOC.length);
    const state = search(open(stateOf(DOC, atEnd)), 'cancion');
    expect(findStateOf(state).activeIndex).toBe(0);
  });

  it('clears matches for an empty query and shows none for a miss', () => {
    const state = search(open(stateOf(DOC)), 'cancion');
    expect(findStateOf(search(state, '')).matches).toEqual([]);
    const miss = findStateOf(search(state, 'zzz'));
    expect(miss).toMatchObject({ matches: [], activeIndex: null });
  });

  it('searches a new query from the last visited match', () => {
    let state = search(open(stateOf(DOC)), 'cancion');
    const third = findStateOf(state).matches[2];
    state = apply(state, {
      selection: EditorSelection.single(third.from, third.to),
      effects: selectFindMatchEffect.of({ index: 2, movesAnchor: true })
    });
    expect(activeText(state)).toBe('CANCION');
    // "can" also matches at line starts before it; the search starts here.
    expect(activeText(search(state, 'can'))).toBe('CAN');
  });

  it('keeps the anchor when only showing a query match', () => {
    let state = search(open(stateOf(DOC)), 'cancion');
    const second = findStateOf(state).matches[1];
    state = apply(state, {
      selection: EditorSelection.single(second.from, second.to),
      effects: selectFindMatchEffect.of({ index: 1, movesAnchor: false })
    });
    expect(activeText(search(state, 'cancion'))).toBe('Canción');
  });

  it('searches from where the user moved the caret', () => {
    let state = search(open(stateOf(DOC)), 'cancion');
    state = apply(state, {
      selection: EditorSelection.single(DOC.indexOf('La '))
    });
    expect(activeText(search(state, 'cancion'))).toBe('CANCION');
  });
});

describe('find state through document changes', () => {
  it('recomputes matches and keeps the active one after an edit before it', () => {
    let state = search(open(stateOf(DOC)), 'cancion');
    state = apply(state, {
      effects: selectFindMatchEffect.of({ index: 1, movesAnchor: true })
    });
    state = apply(state, { changes: { from: 0, insert: 'Una canción. ' } });
    const value = findStateOf(state);
    expect(value.matches).toHaveLength(4);
    // Still the "canción" of line two, now the third match.
    expect(value.activeIndex).toBe(2);
    expect(activeText(state)).toBe('canción');
    const lineTwo = state.doc.line(2);
    expect(activeFindMatch(value)?.from).toBe(lineTwo.from + 5);
  });

  it('moves to the next match when the active one is edited away', () => {
    let state = search(open(stateOf(DOC)), 'cancion');
    state = apply(state, {
      effects: selectFindMatchEffect.of({ index: 1, movesAnchor: true })
    });
    const active = activeFindMatch(findStateOf(state));
    if (!active) {
      throw new Error('expected an active match');
    }
    state = apply(state, {
      changes: { from: active.from, to: active.to, insert: 'tema' }
    });
    expect(findStateOf(state).matches).toHaveLength(2);
    expect(activeText(state)).toBe('CANCION');
  });

  it('finds matches the edit creates and ignores edits while closed', () => {
    let state = search(open(stateOf('one')), 'two');
    expect(findStateOf(state).matches).toEqual([]);
    state = apply(state, { changes: { from: 3, insert: ' two' } });
    expect(findStateOf(state)).toMatchObject({
      matches: [{ from: 4, to: 7 }],
      activeIndex: 0
    });
    const closed = apply(state, { effects: closeFindEffect.of(null) });
    const edited = apply(closed, { changes: { from: 0, insert: 'two ' } });
    expect(findStateOf(edited)).toBe(findStateOf(closed));
  });
});

describe('opening and closing', () => {
  it('keeps the last query after closing and reuses it on reopen', () => {
    let state = search(open(stateOf(DOC)), 'cancion');
    state = apply(state, { effects: closeFindEffect.of(null) });
    expect(findStateOf(state)).toMatchObject({
      isOpen: false,
      query: 'cancion',
      matches: [],
      activeIndex: null
    });
    state = open(state);
    expect(findStateOf(state).matches).toHaveLength(3);
  });

  it('opens with the prefilled query', () => {
    const state = open(stateOf(DOC), 'final');
    expect(findStateOf(state)).toMatchObject({
      query: 'final',
      activeIndex: 0
    });
  });
});

describe('findPrefill', () => {
  it('uses a non-empty single-line selection', () => {
    const from = DOC.indexOf('Otra');
    expect(
      findPrefill(stateOf(DOC, EditorSelection.single(from, from + 4)))
    ).toBe('Otra');
  });

  it('ignores an empty or multi-line selection', () => {
    expect(findPrefill(stateOf(DOC, EditorSelection.single(3)))).toBeNull();
    expect(
      findPrefill(stateOf(DOC, EditorSelection.single(2, DOC.indexOf('dos'))))
    ).toBeNull();
  });
});

describe('live preview reveal', () => {
  it('reveals the active match only while find is open', () => {
    let state = stateOf(DOC);
    expect(state.facet(livePreviewReveal)).toEqual([]);
    state = search(open(state), 'final');
    const from = DOC.indexOf('final');
    expect(state.facet(livePreviewReveal)).toEqual([{ from, to: from + 5 }]);
    state = apply(state, { effects: closeFindEffect.of(null) });
    expect(state.facet(livePreviewReveal)).toEqual([]);
  });

  it('keeps the same reveal value while the active match is unchanged', () => {
    const state = search(open(stateOf(DOC)), 'final');
    const moved = apply(state, { selection: EditorSelection.single(0) });
    expect(moved.facet(livePreviewReveal)).toBe(state.facet(livePreviewReveal));
  });
});
