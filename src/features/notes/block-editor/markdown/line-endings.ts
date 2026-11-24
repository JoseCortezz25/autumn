/**
 * Line endings of a note. Notes are stored exactly as written, so a note
 * typed on Windows or written by an agent may use CRLF. Unchanged blocks keep
 * their bytes; only blocks the block editor writes again use the note's
 * dominant line ending.
 */

export const LINE_ENDINGS = {
  lf: '\n',
  crlf: '\r\n'
} as const;

export type LineEnding = (typeof LINE_ENDINGS)[keyof typeof LINE_ENDINGS];

/** CRLF when most line breaks of `source` are CRLF, otherwise LF. */
export function detectLineEnding(source: string): LineEnding {
  let crlf = 0;
  let lf = 0;
  for (let index = source.indexOf('\n'); index !== -1;) {
    if (index > 0 && source[index - 1] === '\r') {
      crlf += 1;
    } else {
      lf += 1;
    }
    index = source.indexOf('\n', index + 1);
  }
  return crlf > lf ? LINE_ENDINGS.crlf : LINE_ENDINGS.lf;
}

/** `text` with every line break (`\n` or `\r\n`) written as `lineEnding`. */
export function withLineEnding(text: string, lineEnding: LineEnding): string {
  return text.replace(/\r?\n/g, lineEnding);
}

/** Number of line breaks (`\n`, with or without a preceding `\r`) in `text`. */
export function countLineBreaks(text: string): number {
  let count = 0;
  for (let index = text.indexOf('\n'); index !== -1;) {
    count += 1;
    index = text.indexOf('\n', index + 1);
  }
  return count;
}
