import type { MarkdownConfig } from '@lezer/markdown';
import { splitTableRow } from '../model/markdown-table';

/** A GFM delimiter row (`| --- | :-: |`), as `@lezer/markdown` accepts it. */
const DELIMITER_ROW = /^[>\s]*\|?(\s*:?-+:?\s*\|)+(\s*:?-+:?\s*)?$/;

/** True when `text` holds a `|` that is not escaped. */
function hasPipe(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '\\') {
      index += 1;
    } else if (char === '|') {
      return true;
    }
  }
  return false;
}

/** True when the leaf's first two lines are a table header and delimiter. */
function isTable(content: string): boolean {
  const [header, delimiter] = content.split('\n');
  return (
    header !== undefined &&
    delimiter !== undefined &&
    hasPipe(header) &&
    DELIMITER_ROW.test(delimiter) &&
    splitTableRow(header).length === splitTableRow(delimiter).length
  );
}

/**
 * Ends a table at the first line without a `|`. GFM continues a table until
 * a blank line, so text typed right below one became a new row; here it
 * starts its own block instead (paragraph, list, heading...).
 */
export const tableEndSyntax: MarkdownConfig = {
  parseBlock: [
    {
      name: 'TableEnd',
      endLeaf(_cx, line, leaf) {
        return !hasPipe(line.text.slice(line.pos)) && isTable(leaf.content);
      }
    }
  ]
};
