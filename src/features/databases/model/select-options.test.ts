import { describe, expect, it } from 'vitest';
import {
  MAX_OPTION_NAME_CHARS,
  MAX_SELECT_OPTIONS,
  OPTION_COLORS,
  OPTION_COLOR_ORDER,
  OPTION_NAME_PROBLEMS,
  bulkOptionNames,
  checkOptionName,
  creatableOptionName,
  filterSelectOptions,
  isOptionColor,
  nextOptionColor,
  rotatingOptionColors,
  selectOptionsOf
} from './select-options';
import type { SelectOptionView } from './select-options';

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

function manyOptions(count: number): SelectOptionView[] {
  return Array.from({ length: count }, (_, index) => ({
    name: `Option ${index}`,
    color: OPTION_COLORS.default
  }));
}

describe('rotatingOptionColors', () => {
  it('gives every name a different, non-default color in palette order', () => {
    expect(
      rotatingOptionColors(['Not started', 'In progress', 'Done'])
    ).toEqual({
      'Not started': OPTION_COLORS.gray,
      'In progress': OPTION_COLORS.orange,
      Done: OPTION_COLORS.yellow
    });
  });

  it('continues the rotation after the existing options', () => {
    expect(rotatingOptionColors(['Later'], 2)).toEqual({
      Later: nextOptionColor(2)
    });
  });
});

describe('checkOptionName', () => {
  it('accepts a trimmed new name', () => {
    expect(checkOptionName(OPTIONS, '  Blocked ')).toEqual({
      ok: true,
      name: 'Blocked'
    });
  });

  it('refuses empty, too long and duplicate names (case and accents ignored)', () => {
    expect(checkOptionName(OPTIONS, '   ')).toEqual({
      ok: false,
      problem: OPTION_NAME_PROBLEMS.empty
    });
    expect(
      checkOptionName(OPTIONS, 'x'.repeat(MAX_OPTION_NAME_CHARS + 1))
    ).toEqual({ ok: false, problem: OPTION_NAME_PROBLEMS.tooLong });
    expect(checkOptionName(OPTIONS, 'resume')).toEqual({
      ok: false,
      problem: OPTION_NAME_PROBLEMS.duplicate
    });
    expect(checkOptionName(OPTIONS, 'TODO')).toEqual({
      ok: false,
      problem: OPTION_NAME_PROBLEMS.duplicate
    });
  });

  it('lets a rename change only the case of its own name', () => {
    expect(checkOptionName(OPTIONS, 'TODO', 'Todo')).toEqual({
      ok: true,
      name: 'TODO'
    });
    expect(checkOptionName(OPTIONS, 'todo', 'In progress')).toEqual({
      ok: false,
      problem: OPTION_NAME_PROBLEMS.duplicate
    });
  });

  it('refuses a new option at the limit but still allows renames', () => {
    const full = manyOptions(MAX_SELECT_OPTIONS);
    expect(checkOptionName(full, 'One more')).toEqual({
      ok: false,
      problem: OPTION_NAME_PROBLEMS.limit
    });
    expect(checkOptionName(full, 'Renamed', 'Option 0')).toEqual({
      ok: true,
      name: 'Renamed'
    });
  });
});

describe('bulkOptionNames', () => {
  it('splits commas and lines into new names, in order', () => {
    expect(bulkOptionNames([], 'Not started, In progress\nDone')).toEqual({
      names: ['Not started', 'In progress', 'Done'],
      hasRefused: false
    });
  });

  it('skips blanks silently and refuses duplicates of existing or earlier parts', () => {
    expect(bulkOptionNames(OPTIONS, 'A, , todo, a, Résumé, B')).toEqual({
      names: ['A', 'B'],
      hasRefused: true
    });
  });

  it('stops at the option limit', () => {
    const result = bulkOptionNames(
      manyOptions(MAX_SELECT_OPTIONS - 1),
      'X, Y, Z'
    );
    expect(result).toEqual({ names: ['X'], hasRefused: true });
  });
});
