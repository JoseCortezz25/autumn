import { describe, expect, it } from 'vitest';
import {
  findMatches,
  findMatchesInText,
  foldQuery,
  foldText
} from './find-matches';

/** U+0301 COMBINING ACUTE ACCENT: builds decomposed (NFD) text. */
const ACUTE = String.fromCodePoint(0x0301);

/** The document text each match covers. */
function matchedText(source: string, query: string): string[] {
  return findMatchesInText(source, query).map(match =>
    source.slice(match.from, match.to)
  );
}

describe('foldText', () => {
  it('lower-cases and drops accents', () => {
    expect(foldText('Nació EN Bogotá, Ñandú').text).toBe(
      'nacio en bogota, nandu'
    );
  });

  it('maps every folded unit back to its source character', () => {
    // "é" written as `e` + U+0301 is two source units and one folded unit.
    const source = `Cafe${ACUTE} x`;
    const folded = foldText(source);
    expect(folded.text).toBe('cafe x');
    expect(Array.from(folded.starts)).toEqual([0, 1, 2, 3, 5, 6]);
    // The accent joins the "e" before it.
    expect(Array.from(folded.ends)).toEqual([1, 2, 3, 5, 6, 7]);
  });

  it('keeps surrogate pairs whole and folds characters that change length', () => {
    const folded = foldText('😀İ');
    expect(folded.text).toBe('😀i');
    expect(Array.from(folded.starts)).toEqual([0, 0, 2]);
    expect(Array.from(folded.ends)).toEqual([2, 2, 3]);
  });
});

describe('findMatches', () => {
  it('is case-insensitive', () => {
    expect(matchedText('Note, NOTE and note.', 'nOtE')).toEqual([
      'Note',
      'NOTE',
      'note'
    ]);
  });

  it('is accent-insensitive in both directions', () => {
    // "nación" starts with "nació", so it matches too.
    expect(matchedText('La nación nació aquí', 'nacio')).toEqual([
      'nació',
      'nació'
    ]);
    expect(matchedText('La NACION nacio aqui', 'nació')).toEqual([
      'NACIO',
      'nacio'
    ]);
    expect(matchedText('Él y EL', 'el')).toEqual(['Él', 'EL']);
    expect(matchedText('pingüino', 'PINGUINO')).toEqual(['pingüino']);
  });

  it('maps matches to exact offsets when folding changes the length', () => {
    // Decomposed accents (NFD text): the match covers the combining mark.
    const decomposed = `una nacio${ACUTE}n y otra nacio${ACUTE}n`;
    const matches = findMatchesInText(decomposed, 'nación');
    expect(matches).toEqual([
      { from: 4, to: 11 },
      { from: 19, to: 26 }
    ]);
    expect(matches.map(m => decomposed.slice(m.from, m.to))).toEqual([
      `nacio${ACUTE}n`,
      `nacio${ACUTE}n`
    ]);
    // A match ending on the accented letter includes its accent.
    expect(matchedText(decomposed, 'nacio')).toEqual([
      `nacio${ACUTE}`,
      `nacio${ACUTE}`
    ]);
    // Text after astral characters and "İ" (one unit, folds to "i") keeps
    // its offsets.
    const mixed = '😀 İstanbul 😀 istanbul';
    expect(findMatchesInText(mixed, 'istanbul')).toEqual([
      { from: 3, to: 11 },
      { from: 15, to: 23 }
    ]);
  });

  it('matches literally, never as a regular expression', () => {
    expect(matchedText('a.b axb (c) [d]', 'a.b')).toEqual(['a.b']);
    expect(matchedText('a.b axb (c) [d]', '(c)')).toEqual(['(c)']);
    expect(matchedText('a.b axb', '.*')).toEqual([]);
  });

  it('finds nothing for an empty query or one that folds to nothing', () => {
    expect(findMatchesInText('anything', '')).toEqual([]);
    expect(findMatchesInText('anything', ACUTE)).toEqual([]);
    expect(foldQuery(ACUTE)).toBe('');
  });

  it('accepts one-character queries', () => {
    expect(findMatchesInText('aXa', 'a')).toEqual([
      { from: 0, to: 1 },
      { from: 2, to: 3 }
    ]);
  });

  it('never overlaps matches but keeps adjacent ones', () => {
    expect(findMatchesInText('aaaa', 'aa')).toEqual([
      { from: 0, to: 2 },
      { from: 2, to: 4 }
    ]);
    expect(findMatchesInText('aaa', 'aa')).toEqual([{ from: 0, to: 2 }]);
    expect(findMatchesInText('abab', 'ab')).toEqual([
      { from: 0, to: 2 },
      { from: 2, to: 4 }
    ]);
  });

  it('reports offsets across lines of a multi-line document', () => {
    const doc = '# Título\n\nPrimera línea\nsegunda LÍNEA\n\nfin';
    const matches = findMatchesInText(doc, 'linea');
    expect(matches.map(m => doc.slice(m.from, m.to))).toEqual([
      'línea',
      'LÍNEA'
    ]);
    expect(matches[0].from).toBe(doc.indexOf('línea'));
    expect(matches[1].from).toBe(doc.indexOf('LÍNEA'));
    // Queries never cross a line break they do not contain.
    expect(findMatchesInText(doc, 'línea segunda')).toEqual([]);
  });

  it('reuses one folded document for several queries', () => {
    const folded = foldText('Árbol y arbusto');
    expect(findMatches(folded, 'ar')).toEqual([
      { from: 0, to: 2 },
      { from: 8, to: 10 }
    ]);
    expect(findMatches(folded, 'ÁRBOL')).toEqual([{ from: 0, to: 5 }]);
  });

  it('never splits a character when the query matches part of it', () => {
    // "한" folds to three jamo; a query for its last two still selects the
    // whole syllable, once.
    const source = '한글';
    const jamo = foldText('한').text;
    expect(jamo.length).toBe(3);
    expect(findMatchesInText(source, jamo.slice(1))).toEqual([
      { from: 0, to: 1 }
    ]);
  });
});
