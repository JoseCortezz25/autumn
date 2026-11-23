/**
 * The built-in PDF fonts (Helvetica, Courier) encode text as WinAnsi
 * (Windows-1252): printable ASCII, Latin-1 and 27 extra characters such as
 * curly quotes, dashes, `€` and `•`. Anything else (emoji, CJK, most
 * symbols) has no glyph and would print as garbage, so it becomes `?`.
 */

/** Characters WinAnsi places in 0x80–0x9F. */
const WIN_ANSI_EXTRAS = new Set(
  Array.from('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ', character =>
    character.codePointAt(0)
  )
);

export const UNSUPPORTED_CHARACTER = '?';

const TAB_SPACES = '    ';

function isWinAnsi(codePoint: number): boolean {
  return (
    (codePoint >= 0x20 && codePoint <= 0x7e) ||
    (codePoint >= 0xa0 && codePoint <= 0xff) ||
    WIN_ANSI_EXTRAS.has(codePoint)
  );
}

/** Variation selector 16, zero-width joiner and skin tones. */
function isEmojiModifier(codePoint: number): boolean {
  return (
    codePoint === 0xfe0f ||
    codePoint === 0x200d ||
    (codePoint >= 0x1f3fb && codePoint <= 0x1f3ff)
  );
}

/**
 * `text` with every character the standard fonts cannot draw replaced by
 * `?` (one per code point; emoji modifiers and joiners are dropped). Line
 * breaks stay, tabs become spaces and other control characters are dropped.
 */
export function toWinAnsiText(text: string): string {
  let result = '';
  for (const character of text) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (character === '\n') {
      result += character;
    } else if (character === '\t') {
      result += TAB_SPACES;
    } else if (codePoint < 0x20 || codePoint === 0x7f) {
      continue;
    } else if (isEmojiModifier(codePoint)) {
      // Part of the previous emoji, which already became `?`.
      continue;
    } else {
      result += isWinAnsi(codePoint) ? character : UNSUPPORTED_CHARACTER;
    }
  }
  return result;
}
