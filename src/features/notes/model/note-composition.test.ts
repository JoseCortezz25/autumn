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
  it('follows the toggle when live-only is off', () => {
    expect(resolveEditorMode({ isLiveOnly: false, requestedMode: 'raw' })).toBe(
      'raw'
    );
    expect(
      resolveEditorMode({ isLiveOnly: false, requestedMode: 'live' })
    ).toBe('live');
  });

  it('always edits live in live-only', () => {
    expect(resolveEditorMode({ isLiveOnly: true, requestedMode: 'raw' })).toBe(
      'live'
    );
  });
});
