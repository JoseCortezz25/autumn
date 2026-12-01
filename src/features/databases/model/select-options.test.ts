import { describe, expect, it } from 'vitest';
import {
  OPTION_COLORS,
  OPTION_COLOR_ORDER,
  creatableOptionName,
  filterSelectOptions,
  isOptionColor,
  nextOptionColor,
  selectOptionsOf
} from './select-options';

const OPTIONS = [
  { name: 'Todo', color: OPTION_COLORS.default },
  { name: 'In progress', color: OPTION_COLORS.blue },
  { name: 'Résumé', color: OPTION_COLORS.green }
];

describe('select options', () => {
  it('reads every option with its color, defaulting unknown or missing ones', () => {
    expect(
      selectOptionsOf({
        id: 'c',
        name: 'Status',
        type: 'select',
        options: ['Todo', 'Done', 'Later'],
        optionColors: { Done: 'green', Later: 'brown' }
      })
    ).toEqual([
      { name: 'Todo', color: 'default' },
      { name: 'Done', color: 'green' },
      { name: 'Later', color: 'default' }
    ]);
    expect(
      selectOptionsOf({ id: 'c', name: 'Status', type: 'select' })
    ).toEqual([]);
    expect(
      selectOptionsOf({
        id: 'c',
        name: 'Status',
        type: 'select',
        options: ['toString']
      })
    ).toEqual([{ name: 'toString', color: 'default' }]);
  });

  it('matches the contract color set and cycles new colors without default', () => {
    expect(OPTION_COLOR_ORDER).toEqual([
      'default',
      'gray',
      'orange',
      'yellow',
      'green',
      'teal',
      'blue',
      'purple',
      'pink',
      'red'
    ]);
    expect(isOptionColor('teal')).toBe(true);
    expect(isOptionColor('brown')).toBe(false);
    expect(nextOptionColor(0)).toBe('gray');
    expect(nextOptionColor(1)).toBe('orange');
    expect(nextOptionColor(9)).toBe('gray');
    const cycle = Array.from({ length: 18 }, (_, index) =>
      nextOptionColor(index)
    );
    expect(cycle).not.toContain('default');
  });

  it('filters by contained text, ignoring case and accents', () => {
    expect(filterSelectOptions(OPTIONS, '  ').map(o => o.name)).toEqual([
      'Todo',
      'In progress',
      'Résumé'
    ]);
    expect(filterSelectOptions(OPTIONS, 'PROG').map(o => o.name)).toEqual([
      'In progress'
    ]);
    expect(filterSelectOptions(OPTIONS, 'resu').map(o => o.name)).toEqual([
      'Résumé'
    ]);
    expect(filterSelectOptions(OPTIONS, 'zzz')).toEqual([]);
  });

  it('offers to create only text that is not blank and not an option yet', () => {
    expect(creatableOptionName(OPTIONS, '  Blocked ')).toBe('Blocked');
    expect(creatableOptionName(OPTIONS, 'todo')).toBeNull();
    expect(creatableOptionName(OPTIONS, '   ')).toBeNull();
    expect(creatableOptionName(OPTIONS, 'Todo later')).toBe('Todo later');
  });
});
