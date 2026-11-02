/** Title limit shared with the Rust `NoteTitle` (`MAX_NOTE_TITLE_CHARS`). */
export const MAX_QUICK_NOTE_TITLE_CHARS = 200;

export interface QuickNoteDraft {
  title: string;
  content: string;
}

const CONTROL_CHARACTERS = /\p{Cc}/gu;
const LEADING_BLANK_LINES = /^(?:[ \t\r]*\n)+/;

/**
 * Splits quick-note text into a note title and body. The first line (trimmed,
 * capped at 200 characters) is the title; everything after it is content.
 * Text beyond the cap on the first line moves to the start of the content, so
 * nothing the user typed is dropped. Returns `null` for blank input.
 */
export function splitQuickNoteText(text: string): QuickNoteDraft | null {
  const trimmed = text.trim();
  if (trimmed === '') {
    return null;
  }

  const newlineIndex = trimmed.indexOf('\n');
  const firstLine =
    newlineIndex === -1 ? trimmed : trimmed.slice(0, newlineIndex);
  const rest = newlineIndex === -1 ? '' : trimmed.slice(newlineIndex + 1);

  // Titles reject control characters (tabs included) in Rust; use spaces.
  const firstLineCharacters = Array.from(
    firstLine.replace(CONTROL_CHARACTERS, ' ').trim()
  );
  const title = firstLineCharacters
    .slice(0, MAX_QUICK_NOTE_TITLE_CHARS)
    .join('')
    .trim();
  const overflow = firstLineCharacters
    .slice(MAX_QUICK_NOTE_TITLE_CHARS)
    .join('')
    .trim();
  const body = rest.replace(LEADING_BLANK_LINES, '');

  return {
    title,
    content: [overflow, body].filter(part => part !== '').join('\n')
  };
}
