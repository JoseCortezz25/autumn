// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import sharedContract from '../../../../docs/contracts/notes-contract.json';
import {
  ALL_NOTE_ICONS,
  DEFAULT_NOTE_ICON_ID,
  NOTE_ICON_CATEGORIES,
  NOTE_ICON_COLORS,
  RANDOM_NOTE_ICON_COLORS,
  filterNoteIcons,
  getNoteIconEntry,
  noteIconLabel,
  pickRandomNoteIcon,
  readRecentNoteIcons,
  rememberNoteIcon,
  resolveNoteIconColor,
  resolveNoteIconEntry
} from './note-icon';

describe('note-icon catalog & helpers', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('includes every default random icon and color declared in the shared contract', () => {
    expect([...NOTE_ICON_COLORS]).toEqual(sharedContract.note.iconColors);
    expect([...RANDOM_NOTE_ICON_COLORS]).toEqual(
      sharedContract.note.randomIconColors
    );
    for (const slug of sharedContract.note.defaultRandomIcons) {
      expect(
        getNoteIconEntry(slug),
        `missing catalog icon: ${slug}`
      ).not.toBeNull();
    }
    expect(NOTE_ICON_CATEGORIES.length).toBeGreaterThanOrEqual(8);
    expect(ALL_NOTE_ICONS.length).toBeGreaterThanOrEqual(190);
  });

  it('resolves unknown or null slugs and colors to safe defaults', () => {
    expect(resolveNoteIconEntry(null).id).toBe(DEFAULT_NOTE_ICON_ID);
    expect(resolveNoteIconEntry('future-unknown-slug').id).toBe(
      DEFAULT_NOTE_ICON_ID
    );
    expect(resolveNoteIconEntry('rocket-launch').id).toBe('rocket-launch');
    expect(resolveNoteIconColor(null)).toBe('default');
    expect(resolveNoteIconColor('neon')).toBe('default');
    expect(resolveNoteIconColor('purple')).toBe('purple');
  });

  it('filters by category, slug words, and curated keywords', () => {
    const byKeyword = filterNoteIcons('startup');
    expect(byKeyword.map(entry => entry.id)).toContain('rocket-launch');

    const byMultiWord = filterNoteIcons('git repo');
    expect(byMultiWord.map(entry => entry.id)).toContain('git-branch');

    const techOnly = filterNoteIcons('', 'tech');
    expect(techOnly.length).toBeGreaterThan(0);
    expect(techOnly.every(entry => entry.category === 'tech')).toBe(true);

    const techFiltered = filterNoteIcons('security', 'tech');
    expect(techFiltered.map(entry => entry.id)).toContain('shield-check');
    expect(filterNoteIcons('zzz-nonexistent-icon')).toEqual([]);
  });

  it('picks a random catalog icon and vibrant color avoiding the excluded icon', () => {
    for (let index = 0; index < 20; index += 1) {
      const next = pickRandomNoteIcon('rocket-launch');
      expect(next.icon).not.toBe('rocket-launch');
      expect(getNoteIconEntry(next.icon)).not.toBeNull();
      expect(RANDOM_NOTE_ICON_COLORS as readonly string[]).toContain(
        next.iconColor
      );
    }
  });

  it('formats labels and persists recent icons cleanly', () => {
    expect(noteIconLabel('rocket-launch')).toBe('rocket launch');
    expect(readRecentNoteIcons()).toEqual([]);
    rememberNoteIcon('rocket-launch');
    rememberNoteIcon('compass');
    rememberNoteIcon('rocket-launch');
    rememberNoteIcon('not-in-catalog');
    expect(readRecentNoteIcons()).toEqual(['rocket-launch', 'compass']);
  });
});
