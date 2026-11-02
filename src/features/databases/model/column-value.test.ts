import { describe, expect, it } from 'vitest';
import {
  cellText,
  isChecked,
  parseCellInput,
  parseOptionList
} from './column-value';

const OPTIONS = ['Todo', 'Done'];

describe('parseCellInput', () => {
  it('reads text, clearing on empty', () => {
    expect(parseCellInput('text', 'hi')).toEqual({
      kind: 'value',
      value: 'hi'
    });
    expect(parseCellInput('text', '')).toEqual({ kind: 'value', value: null });
    expect(parseCellInput('text', 'x'.repeat(1001))).toEqual({
      kind: 'invalid'
    });
  });

  it('reads finite numbers only', () => {
    expect(parseCellInput('number', ' 3.5 ')).toEqual({
      kind: 'value',
      value: 3.5
    });
    expect(parseCellInput('number', '')).toEqual({
      kind: 'value',
      value: null
    });
    expect(parseCellInput('number', 'abc')).toEqual({ kind: 'invalid' });
    expect(parseCellInput('number', 'Infinity')).toEqual({ kind: 'invalid' });
  });

  it('reads real calendar dates only', () => {
    expect(parseCellInput('date', '2024-02-29')).toEqual({
      kind: 'value',
      value: '2024-02-29'
    });
    expect(parseCellInput('date', '2023-02-29')).toEqual({ kind: 'invalid' });
    expect(parseCellInput('date', '29/02/2024')).toEqual({ kind: 'invalid' });
  });

  it('accepts select values only from the options', () => {
    expect(parseCellInput('select', 'Done', OPTIONS)).toEqual({
      kind: 'value',
      value: 'Done'
    });
    expect(parseCellInput('select', 'Other', OPTIONS)).toEqual({
      kind: 'invalid'
    });
    expect(parseCellInput('select', '', OPTIONS)).toEqual({
      kind: 'value',
      value: null
    });
  });
});

describe('cellText and isChecked', () => {
  it('shows only text and number values; invalid values show empty', () => {
    expect(cellText('a')).toBe('a');
    expect(cellText(4)).toBe('4');
    expect(cellText(true)).toBe('');
    expect(cellText(null)).toBe('');
  });

  it('treats only true as checked', () => {
    expect(isChecked(true)).toBe(true);
    expect(isChecked('true')).toBe(false);
  });
});

describe('parseOptionList', () => {
  it('trims, drops empties and duplicates, keeps order', () => {
    expect(parseOptionList(' Todo, Done ,,Todo, ')).toEqual(['Todo', 'Done']);
  });
});
