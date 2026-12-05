/**
 * How the notes field follows its text where the webview has no CSS
 * `field-sizing`: typing that still fits changes nothing; text that
 * overflows grows the field to its scroll height (one layout read, no
 * collapse); only text that may need fewer lines (removed text, fewer line
 * breaks, a new width) measures the field from zero again.
 */
export const NOTES_FIELD_FITS = {
  keep: 'keep',
  grow: 'grow',
  remeasure: 'remeasure'
} as const;

export type NotesFieldFit =
  (typeof NOTES_FIELD_FITS)[keyof typeof NOTES_FIELD_FITS];

export interface NotesFieldFitInputs {
  /** The text the field was last fitted to. */
  previous: string;
  next: string;
  /** The field's width changed since it was last fitted. */
  hasNewWidth: boolean;
  scrollHeight: number;
  clientHeight: number;
}

function lineBreaksOf(text: string): number {
  let count = 0;
  for (let index = text.indexOf('\n'); index !== -1;) {
    count += 1;
    index = text.indexOf('\n', index + 1);
  }
  return count;
}

export function notesFieldFitOf({
  previous,
  next,
  hasNewWidth,
  scrollHeight,
  clientHeight
}: NotesFieldFitInputs): NotesFieldFit {
  if (
    hasNewWidth ||
    next.length < previous.length ||
    lineBreaksOf(next) < lineBreaksOf(previous)
  ) {
    return NOTES_FIELD_FITS.remeasure;
  }
  return scrollHeight > clientHeight
    ? NOTES_FIELD_FITS.grow
    : NOTES_FIELD_FITS.keep;
}
