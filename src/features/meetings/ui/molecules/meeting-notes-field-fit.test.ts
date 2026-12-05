import { describe, expect, it } from 'vitest';
import { NOTES_FIELD_FITS, notesFieldFitOf } from './meeting-notes-field-fit';

const BASE = {
  previous: 'one line',
  next: 'one line!',
  hasNewWidth: false,
  scrollHeight: 26,
  clientHeight: 26
};

describe('notesFieldFitOf', () => {
  it('keeps the height while typed text still fits', () => {
    expect(notesFieldFitOf(BASE)).toBe(NOTES_FIELD_FITS.keep);
  });

  it('grows in place when the text overflows, without measuring from zero', () => {
    expect(
      notesFieldFitOf({ ...BASE, next: 'one line\nand two', scrollHeight: 52 })
    ).toBe(NOTES_FIELD_FITS.grow);
  });

  it('measures again when text is removed', () => {
    expect(
      notesFieldFitOf({ ...BASE, previous: 'one line!', next: 'one line' })
    ).toBe(NOTES_FIELD_FITS.remeasure);
  });

  it('measures again when the text loses lines without getting shorter', () => {
    expect(
      notesFieldFitOf({ ...BASE, previous: 'a\nb\nc', next: 'a b c d' })
    ).toBe(NOTES_FIELD_FITS.remeasure);
  });

  it('measures again when the field got a new width', () => {
    expect(
      notesFieldFitOf({ ...BASE, next: BASE.previous, hasNewWidth: true })
    ).toBe(NOTES_FIELD_FITS.remeasure);
  });
});
