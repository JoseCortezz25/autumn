import { describe, expect, it } from 'vitest';
import { bestFuzzyScore, fuzzyScore, normalizeForSearch } from './fuzzy-match';

function score(query: string, text: string): number {
  const result = fuzzyScore(query, text);
  if (result === null) {
    throw new Error(`"${query}" should match "${text}"`);
  }
  return result;
}

describe('normalizeForSearch', () => {
  it('lower-cases and strips accents', () => {
    expect(normalizeForSearch('Canción ÁRBOL Pingüino')).toBe(
      'cancion arbol pinguino'
    );
  });
});

describe('fuzzyScore', () => {
  it('matches everything with an empty query', () => {
    expect(fuzzyScore('', 'Anything')).toBe(0);
    expect(fuzzyScore('   ', 'Anything')).toBe(0);
  });

  it('is case and accent insensitive', () => {
    expect(fuzzyScore('cancion', 'Canción de cuna')).not.toBeNull();
    expect(fuzzyScore('CANCIÓN', 'cancion')).not.toBeNull();
  });

  it('ranks prefix > word start > substring > subsequence', () => {
    const prefix = score('road', 'Roadmap 2025');
    const wordStart = score('road', 'Product roadmap');
    const substring = score('road', 'Railroad');
    const subsequence = score('rdmp', 'Roadmap');
    expect(prefix).toBeGreaterThan(wordStart);
    expect(wordStart).toBeGreaterThan(substring);
    expect(substring).toBeGreaterThan(subsequence);
  });

  it('ranks an exact match first and shorter texts on ties', () => {
    expect(score('inbox', 'Inbox')).toBeGreaterThan(
      score('inbox', 'Inbox archive')
    );
    expect(score('in', 'Inbox')).toBeGreaterThan(score('in', 'Inbox archive'));
  });

  it('matches a subsequence ignoring spaces in the query', () => {
    expect(fuzzyScore('w s', 'Weekly sync')).not.toBeNull();
    expect(fuzzyScore('wksy', 'Weekly sync')).not.toBeNull();
  });

  it('prefers tight subsequences over scattered ones', () => {
    expect(score('fn', 'Field notes')).toBeGreaterThan(
      score('fn', 'Fix the old garden fountain')
    );
  });

  it('starts a subsequence on a word start', () => {
    expect(fuzzyScore('re', 'Graph view')).toBeNull();
    expect(fuzzyScore('gv', 'Graph view')).not.toBeNull();
  });

  it('returns null when the characters are missing or out of order', () => {
    expect(fuzzyScore('xyz', 'Roadmap')).toBeNull();
    expect(fuzzyScore('pamdaor', 'Roadmap')).toBeNull();
  });
});

describe('bestFuzzyScore', () => {
  it('matches keywords at a word start, ranked just below the label', () => {
    expect(bestFuzzyScore('appear', 'Dark theme', ['appearance'])).toBe(
      (fuzzyScore('appear', 'appearance') ?? 0) - 1
    );
    expect(bestFuzzyScore('dark', 'Dark theme', ['dark mode'])).toBe(
      fuzzyScore('dark', 'Dark theme')
    );
  });

  it('never matches keywords by substring or subsequence', () => {
    // "create" contains "re"; "appearance" has r…e scattered.
    expect(bestFuzzyScore('re', 'New note', ['create'])).toBeNull();
    expect(bestFuzzyScore('re', 'Light theme', ['appearance'])).toBeNull();
    expect(bestFuzzyScore('zzz', 'Dark mode', ['theme'])).toBeNull();
  });
});
