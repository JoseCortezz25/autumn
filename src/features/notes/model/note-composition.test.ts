import { describe, expect, it } from 'vitest';
import {
  isBodyLocked,
  resolveEditorMode,
  shouldClearDefaultTitle
} from './note-composition';

describe('isBodyLocked', () => {
  it('locks the body of an untitled, empty note', () => {
    expect(isBodyLocked('', '')).toBe(true);
    expect(isBodyLocked('   ', '')).toBe(true);
  });

  it('unlocks as soon as the title has text', () => {
    expect(isBodyLocked('Groceries', '')).toBe(false);
    expect(isBodyLocked(' a ', '')).toBe(false);
  });

  it('never hides existing content when the title is cleared', () => {
    expect(isBodyLocked('', 'milk')).toBe(false);
    expect(isBodyLocked('', '\n')).toBe(false);
  });
});

describe('shouldClearDefaultTitle', () => {
  const fresh = { title: 'Untitled', content: '' };

  it('clears the default title of a fresh, empty note', () => {
    expect(shouldClearDefaultTitle(true, fresh, 'Untitled')).toBe(true);
  });

  it('keeps titles of notes that are not fresh, renamed, or have content', () => {
    expect(shouldClearDefaultTitle(false, fresh, 'Untitled')).toBe(false);
    expect(
      shouldClearDefaultTitle(true, { title: 'Plan', content: '' }, 'Untitled')
    ).toBe(false);
    expect(
      shouldClearDefaultTitle(
        true,
        { title: 'Untitled', content: 'x' },
        'Untitled'
      )
    ).toBe(false);
  });
});

describe('resolveEditorMode', () => {
  it('follows the toggle when view-only is off', () => {
    expect(
      resolveEditorMode({
        isViewOnly: false,
        isFreshNote: false,
        requestedMode: 'edit'
      })
    ).toBe('edit');
    expect(
      resolveEditorMode({
        isViewOnly: false,
        isFreshNote: true,
        requestedMode: 'view'
      })
    ).toBe('view');
  });

  it('forces view in view-only, except for a fresh note', () => {
    expect(
      resolveEditorMode({
        isViewOnly: true,
        isFreshNote: false,
        requestedMode: 'edit'
      })
    ).toBe('view');
    expect(
      resolveEditorMode({
        isViewOnly: true,
        isFreshNote: true,
        requestedMode: 'view'
      })
    ).toBe('edit');
  });
});
