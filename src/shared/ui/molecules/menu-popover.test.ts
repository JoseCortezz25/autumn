import { describe, expect, it, vi } from 'vitest';
import { filterMenuEntries } from './menu-popover';
import type { MenuEntry } from './menu-popover';

const onSelect = vi.fn();

const ENTRIES: MenuEntry[] = [
  { kind: 'heading', id: 'heading', label: 'Table' },
  { kind: 'item', id: 'insert', label: 'Insert above', onSelect },
  {
    kind: 'item',
    id: 'clear',
    label: 'Clear contents',
    keywords: ['empty'],
    onSelect
  },
  { kind: 'separator', id: 'separator' },
  { kind: 'submenu', id: 'color', label: 'Color', entries: [] },
  { kind: 'custom', id: 'custom', render: () => null },
  { kind: 'item', id: 'delete', label: 'Délete', onSelect }
];

describe('filterMenuEntries (the menu search field)', () => {
  it('keeps every entry for an empty query', () => {
    expect(filterMenuEntries(ENTRIES, '  ')).toEqual(ENTRIES);
  });

  it('keeps the items and submenu rows whose label or keywords match', () => {
    const ids = (query: string) =>
      filterMenuEntries(ENTRIES, query).map(entry => entry.id);
    expect(ids('INSERT')).toEqual(['insert']);
    expect(ids('empty')).toEqual(['clear']);
    expect(ids('col')).toEqual(['color']);
    // Diacritics are ignored; headings, separators and custom entries go.
    expect(ids('delete')).toEqual(['delete']);
    expect(ids('table')).toEqual([]);
  });
});
