import { describe, expect, it } from 'vitest';
import { insertAtSelection } from './text-insertion';

describe('insertAtSelection', () => {
  it('inserts at the caret and replaces a selection', () => {
    expect(insertAtSelection('abc', 1, 1, 'X')).toEqual({
      value: 'aXbc',
      cursor: 2
    });
    expect(insertAtSelection('abcdef', 1, 4, 'X')).toEqual({
      value: 'aXef',
      cursor: 2
    });
  });

  it('puts block insertions on their own line', () => {
    expect(insertAtSelection('para', 4, 4, '![](x)', true)).toEqual({
      value: 'para\n![](x)\n',
      cursor: 12
    });
    expect(insertAtSelection('', 0, 0, '![](x)', true).value).toBe('![](x)\n');
    expect(insertAtSelection('a\n\nb', 2, 2, 'I', true).value).toBe('a\nI\nb');
  });

  it('clamps out-of-range positions', () => {
    expect(insertAtSelection('ab', 10, 20, 'X').value).toBe('abX');
  });
});
