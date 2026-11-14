import { describe, expect, it } from 'vitest';
import { resolveTabTitle, withLiveTitle } from './tab-title';
import type { LiveTitles } from './tab-title';

const UNTITLED = 'Untitled';
const NONE: LiveTitles = new Map();

describe('withLiveTitle', () => {
  it('records the title typed in a page', () => {
    const live = withLiveTitle(NONE, 'n1', 'Plan');
    expect(live.get('n1')).toBe('Plan');
  });

  it('replaces an earlier live title of the same note', () => {
    const live = withLiveTitle(withLiveTitle(NONE, 'n1', 'Pl'), 'n1', 'Plan');
    expect(live.get('n1')).toBe('Plan');
  });

  it('forgets the title when the page closes', () => {
    const live = withLiveTitle(withLiveTitle(NONE, 'n1', 'Plan'), 'n1', null);
    expect(live.has('n1')).toBe(false);
  });

  it('returns the same map when nothing changes', () => {
    const live = withLiveTitle(NONE, 'n1', 'Plan');
    expect(withLiveTitle(live, 'n1', 'Plan')).toBe(live);
    expect(withLiveTitle(NONE, 'n2', null)).toBe(NONE);
  });

  it('never mutates the previous map', () => {
    const live = withLiveTitle(NONE, 'n1', 'Plan');
    withLiveTitle(live, 'n1', 'Other');
    withLiveTitle(live, 'n1', null);
    expect(live.get('n1')).toBe('Plan');
  });
});

describe('resolveTabTitle', () => {
  const saved = new Map([['n1', 'Untitled meeting']]);

  it('shows the saved title when the page is not open', () => {
    expect(resolveTabTitle('n1', NONE, saved, UNTITLED)).toBe(
      'Untitled meeting'
    );
  });

  it('follows the title being typed before it is saved', () => {
    const live = withLiveTitle(NONE, 'n1', 'Plan de trabajo');
    expect(resolveTabTitle('n1', live, saved, UNTITLED)).toBe(
      'Plan de trabajo'
    );
  });

  it('reads a blank title as untitled', () => {
    const live = withLiveTitle(NONE, 'n1', '   ');
    expect(resolveTabTitle('n1', live, saved, UNTITLED)).toBe(UNTITLED);
  });

  it('falls back to untitled for an unknown note', () => {
    expect(resolveTabTitle('missing', NONE, saved, UNTITLED)).toBe(UNTITLED);
  });
});
