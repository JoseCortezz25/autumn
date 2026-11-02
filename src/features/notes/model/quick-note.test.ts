import { describe, expect, it } from 'vitest';
import { MAX_QUICK_NOTE_TITLE_CHARS, splitQuickNoteText } from './quick-note';

describe('splitQuickNoteText', () => {
  it('uses the first line as title and keeps the rest as content', () => {
    expect(splitQuickNoteText('Groceries\nmilk\n\neggs')).toEqual({
      title: 'Groceries',
      content: 'milk\n\neggs'
    });
  });

  it('uses the whole text as title when there is no newline', () => {
    expect(splitQuickNoteText('Call Ana')).toEqual({
      title: 'Call Ana',
      content: ''
    });
  });

  it('trims the title and the end of the text, keeping body indentation', () => {
    expect(splitQuickNoteText('   Hello   \n  body  ')).toEqual({
      title: 'Hello',
      content: '  body'
    });
  });

  it('caps the title at 200 characters and keeps the overflow as content', () => {
    const draft = splitQuickNoteText('a'.repeat(250));
    expect(draft?.title).toHaveLength(MAX_QUICK_NOTE_TITLE_CHARS);
    expect(draft?.content).toBe('a'.repeat(50));
  });

  it('counts characters by code point, not UTF-16 unit', () => {
    const draft = splitQuickNoteText('😀'.repeat(201));
    expect(Array.from(draft?.title ?? '')).toHaveLength(200);
    expect(draft?.content).toBe('😀');
  });

  it('rejects empty and whitespace-only input', () => {
    expect(splitQuickNoteText('')).toBeNull();
    expect(splitQuickNoteText('  \n\t ')).toBeNull();
  });

  it('replaces control characters in the title with spaces', () => {
    expect(splitQuickNoteText('a\tb')).toEqual({ title: 'a b', content: '' });
  });

  it('drops blank lines between the title and the content', () => {
    expect(splitQuickNoteText('Title\n\n\nbody')).toEqual({
      title: 'Title',
      content: 'body'
    });
  });
});
