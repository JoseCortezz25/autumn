import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { calloutBodyTarget } from './live-preview-widgets';

function stateOf(doc: string): EditorState {
  return EditorState.create({ doc });
}

describe('calloutBodyTarget', () => {
  it('opens a body line when the callout has none left', () => {
    const state = stateOf('> [!callout blue pin]');
    expect(calloutBodyTarget(state, 0)).toEqual({
      changes: { from: 21, insert: '\n> ' },
      selection: { anchor: 24 }
    });
  });

  it('lands at the start of the existing body text', () => {
    const state = stateOf('> [!callout blue pin]\n> Body');
    expect(calloutBodyTarget(state, 0)).toEqual({
      selection: { anchor: 24 }
    });
  });

  it('lands in a blank body line left behind by a deletion', () => {
    const state = stateOf('> [!callout blue pin]\n> ');
    const target = calloutBodyTarget(state, 0);
    expect(target.changes).toBeUndefined();
    expect(target.selection.anchor).toBe(24);
  });

  it('never targets the marker line itself', () => {
    const state = stateOf('> [!callout blue pin]\n> Body');
    expect(calloutBodyTarget(state, 0).selection.anchor).toBeGreaterThan(21);
  });
});
