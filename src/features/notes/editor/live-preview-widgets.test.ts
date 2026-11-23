import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
  IMAGE_LAYOUTS,
  ImageRowWidget,
  calloutBodyTarget
} from './live-preview-widgets';
import type { LivePreviewRuntime } from './live-preview-widgets';
import type { ImageRowEntry } from './live-preview-plan';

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

describe('ImageRowWidget', () => {
  // `eq` never touches the runtime (copy, URLs, labels).
  const runtime = {} as LivePreviewRuntime;
  const left: ImageRowEntry = {
    from: 10,
    to: 40,
    src: 'notacion-image://left',
    alt: 'left',
    width: 300
  };
  const right: ImageRowEntry = {
    from: 41,
    to: 70,
    src: 'notacion-image://right',
    alt: 'right',
    width: null
  };

  function rowAt(images: ImageRowEntry[], anchor: number): ImageRowWidget {
    return new ImageRowWidget(images, anchor, IMAGE_LAYOUTS.block, 0, runtime);
  }

  /** The same images, moved by `delta` (an edit on an earlier line). */
  function shifted(images: ImageRowEntry[], delta: number): ImageRowEntry[] {
    return images.map(image => ({
      ...image,
      from: image.from + delta,
      to: image.to + delta
    }));
  }

  it('keeps its DOM when the row only moved inside the document', () => {
    const row = rowAt([left, right], 10);
    expect(row.eq(rowAt(shifted([left, right], 25), 35))).toBe(true);
  });

  it('is rebuilt when an image moves inside its line', () => {
    // Each image resizes through its offset from the row, so it must be fresh.
    const row = rowAt([left, right], 10);
    const moved = [left, { ...right, from: 42, to: 71 }];
    expect(row.eq(rowAt(moved, 10))).toBe(false);
  });

  it('is rebuilt when an image width, source or count changes', () => {
    const row = rowAt([left, right], 10);
    expect(row.eq(rowAt([left, { ...right, width: 200 }], 10))).toBe(false);
    expect(row.eq(rowAt([left, { ...right, src: 'x' }], 10))).toBe(false);
    expect(row.eq(rowAt([left], 10))).toBe(false);
  });
});
