import { describe, expect, it } from 'vitest';
import {
  COLUMN_TYPE_ORDER,
  cellText,
  isChecked,
  isColumnType,
  isComputedColumnType,
  isEditableColumnType,
  isEmailValue,
  isPhoneValue,
  isUrlValue,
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

describe('parseCellInput for url, email and phone', () => {
  it('reads absolute http(s) URLs, trimmed, clearing on empty', () => {
    expect(parseCellInput('url', ' https://example.com/a?b#c ')).toEqual({
      kind: 'value',
      value: 'https://example.com/a?b#c'
    });
    expect(parseCellInput('url', 'HTTP://Example.com')).toEqual({
      kind: 'value',
      value: 'HTTP://Example.com'
    });
    expect(parseCellInput('url', '')).toEqual({ kind: 'value', value: null });
    for (const invalid of [
      'example.com',
      'ftp://example.com',
      'https://',
      'https:///path',
      'https://exa mple.com',
      `https://a.io/${'x'.repeat(1000)}`
    ]) {
      expect(parseCellInput('url', invalid), invalid).toEqual({
        kind: 'invalid'
      });
    }
  });

  it('reads simple local@domain.tld emails', () => {
    expect(parseCellInput('email', ' me+tag@mail.example.org ')).toEqual({
      kind: 'value',
      value: 'me+tag@mail.example.org'
    });
    expect(parseCellInput('email', '  ')).toEqual({
      kind: 'value',
      value: null
    });
    for (const invalid of ['a@b', '@b.co', 'a@b..co', 'a@b@c.co', 'a b@c.co']) {
      expect(parseCellInput('email', invalid), invalid).toEqual({
        kind: 'invalid'
      });
    }
  });

  it('reads phone numbers: digits and + - ( ) . spaces, with a digit', () => {
    expect(parseCellInput('phone', '+1 (555) 010-0000')).toEqual({
      kind: 'value',
      value: '+1 (555) 010-0000'
    });
    expect(parseCellInput('phone', '')).toEqual({ kind: 'value', value: null });
    for (const invalid of ['+-()', '555-CALL', 'call me']) {
      expect(parseCellInput('phone', invalid), invalid).toEqual({
        kind: 'invalid'
      });
    }
  });

  it('never accepts typed values for computed time columns', () => {
    expect(parseCellInput('created_time', '2024-01-01')).toEqual({
      kind: 'invalid'
    });
    expect(parseCellInput('last_edited_time', '')).toEqual({
      kind: 'invalid'
    });
  });
});

describe('column type classes', () => {
  it('knows the ten types; computed ones are not editable', () => {
    expect(COLUMN_TYPE_ORDER).toHaveLength(10);
    expect(isColumnType('phone')).toBe(true);
    expect(isColumnType('relation')).toBe(false);
    expect(isComputedColumnType('created_time')).toBe(true);
    expect(isEditableColumnType('last_edited_time')).toBe(false);
    expect(isEditableColumnType('relation')).toBe(false);
    expect(isEditableColumnType('url')).toBe(true);
  });

  it('validates URL, email and phone formats like the backend', () => {
    expect(isUrlValue('https://localhost:8080')).toBe(true);
    expect(isUrlValue('mailto:me@example.com')).toBe(false);
    expect(isEmailValue('a@b.co')).toBe(true);
    expect(isEmailValue('a@b.')).toBe(false);
    expect(isPhoneValue('7')).toBe(true);
    expect(isPhoneValue('555\t0100')).toBe(false);
  });
});
