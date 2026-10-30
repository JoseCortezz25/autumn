import { describe, expect, it } from 'vitest';
import {
  PALETTE_SECTION_IDS,
  buildPaletteSections,
  clampActiveIndex,
  flattenPaletteItems,
  moveActiveIndex
} from './palette-items';
import type {
  PaletteNote,
  PaletteOptions,
  PaletteSource
} from './palette-items';

const options: PaletteOptions = {
  sectionLabels: {
    navigation: 'Navigation',
    notes: 'Notes',
    actions: 'Actions'
  },
  untitledLabel: 'Untitled'
};

function note(
  id: string,
  title: string,
  updatedAt: number,
  groupName: string | null = null
): PaletteNote {
  return { id, title, groupName, updatedAt, updatedLabel: `t${updatedAt}` };
}

const source: PaletteSource = {
  navigation: [
    { id: 'home', label: 'Home', icon: 'home', shortcut: '⌘D' },
    { id: 'graph', label: 'Graph view', icon: 'graph', shortcut: '⌘G' }
  ],
  actions: [
    { id: 'newNote', label: 'New note', icon: 'plus', shortcut: '⌘N' },
    {
      id: 'themeDark',
      label: 'Dark theme',
      icon: 'moon',
      keywords: ['appearance']
    }
  ],
  notes: [
    note('a', 'Roadmap 2025', 10, 'Work'),
    note('b', 'Product roadmap', 30),
    note('c', '', 20),
    note('d', 'Railroad', 5)
  ]
};

describe('buildPaletteSections', () => {
  it('lists every command and the recent notes for an empty query', () => {
    const sections = buildPaletteSections(source, '', options);
    expect(sections.map(section => section.id)).toEqual([
      PALETTE_SECTION_IDS.navigation,
      PALETTE_SECTION_IDS.notes,
      PALETTE_SECTION_IDS.actions
    ]);
    expect(sections[1].items.map(item => item.targetId)).toEqual([
      'b',
      'c',
      'a',
      'd'
    ]);
  });

  it('limits the recent notes', () => {
    const sections = buildPaletteSections(source, '', {
      ...options,
      recentNotesLimit: 2
    });
    expect(sections[1].items.map(item => item.targetId)).toEqual(['b', 'c']);
  });

  it('maps notes to rows with group, timestamp and an untitled fallback', () => {
    const [, notes] = buildPaletteSections(source, '', options);
    expect(notes.items[1]).toMatchObject({
      key: 'note:c',
      kind: 'note',
      label: 'Untitled',
      icon: 'note',
      trailing: 't20',
      isShortcut: false
    });
    expect(notes.items[2].hint).toBe('Work');
    expect(notes.items[0].hint).toBeUndefined();
  });

  it('maps commands to rows with their shortcut', () => {
    const [navigation] = buildPaletteSections(source, '', options);
    expect(navigation.items[0]).toEqual({
      key: 'command:home',
      kind: 'command',
      targetId: 'home',
      label: 'Home',
      icon: 'home',
      hint: undefined,
      trailing: '⌘D',
      isShortcut: true
    });
  });

  it('keeps only matches, best first, and drops empty sections', () => {
    const sections = buildPaletteSections(source, 'road', options);
    expect(sections.map(section => section.id)).toEqual([
      PALETTE_SECTION_IDS.notes
    ]);
    expect(sections[0].items.map(item => item.targetId)).toEqual([
      'a',
      'b',
      'd'
    ]);
  });

  it('matches command keywords and the untitled label', () => {
    const byKeyword = buildPaletteSections(source, 'appear', options);
    expect(flattenPaletteItems(byKeyword).map(item => item.key)).toEqual([
      'command:themeDark'
    ]);
    const untitled = buildPaletteSections(source, 'untitled', options);
    expect(flattenPaletteItems(untitled).map(item => item.key)).toEqual([
      'note:c'
    ]);
  });

  it('returns no sections when nothing matches', () => {
    expect(buildPaletteSections(source, 'qqq', options)).toEqual([]);
  });

  it('limits matched notes', () => {
    const many: PaletteSource = {
      ...source,
      notes: Array.from({ length: 80 }, (_, index) =>
        note(`n${index}`, `Note ${index}`, index)
      )
    };
    const sections = buildPaletteSections(many, 'note', {
      ...options,
      matchedNotesLimit: 5
    });
    expect(sections[0].items).toHaveLength(5);
  });
});

describe('active index helpers', () => {
  it('wraps at both ends', () => {
    expect(moveActiveIndex(0, 1, 3)).toBe(1);
    expect(moveActiveIndex(2, 1, 3)).toBe(0);
    expect(moveActiveIndex(0, -1, 3)).toBe(2);
  });

  it('starts from the first or last row when nothing is active', () => {
    expect(moveActiveIndex(-1, 1, 3)).toBe(0);
    expect(moveActiveIndex(-1, -1, 3)).toBe(2);
    expect(moveActiveIndex(0, 1, 0)).toBe(-1);
  });

  it('clamps a stored index to the current list', () => {
    expect(clampActiveIndex(5, 3)).toBe(2);
    expect(clampActiveIndex(-1, 3)).toBe(0);
    expect(clampActiveIndex(0, 0)).toBe(-1);
  });
});
