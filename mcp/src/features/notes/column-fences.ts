/**
 * Column layouts in note Markdown (Pandoc fenced divs, as the app writes
 * them: `:::: columns`, `::: column` … `:::`, `::::`). Excerpts (backlink
 * and search snippets) leave their fence lines out. Mirrors
 * `is_column_fence_line` in `src-tauri/src/features/notes/links.rs`, after
 * the editor's grammar (`src/features/notes/block-editor/markdown/column-layout.ts`).
 */

const PERCENT = String.raw`\d{1,3}(?:\.\d+)?%`;

const FENCE_LINE = new RegExp(
  String.raw`^:{3,}[ \t]*(?:|columns|column|\{[ \t]*\.columns[ \t]*\}|\{[ \t]*\.column(?:[ \t]+width[ \t]*=[ \t]*(?:"${PERCENT}"|${PERCENT}))?[ \t]*\})[ \t]*$`
);

/** A fence line of a column layout (3 or more colons). */
export function isColumnFenceLine(line: string): boolean {
  return FENCE_LINE.test(line);
}

/**
 * `text` with every column fence line blanked: same length, so offsets
 * into `text` (links, matches) stay valid.
 */
export function withoutColumnFences(text: string): string {
  if (!text.includes(':::')) {
    return text;
  }
  return text
    .split('\n')
    .map(line => {
      const content = line.endsWith('\r') ? line.slice(0, -1) : line;
      return isColumnFenceLine(content)
        ? `${' '.repeat(content.length)}${line.slice(content.length)}`
        : line;
    })
    .join('\n');
}
