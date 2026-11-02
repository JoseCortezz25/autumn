/**
 * Pure parser for the embedded database format: a fenced block whose info
 * string is `notacion-database` and whose body is only the database id.
 * Malformed blocks are not databases; they stay plain Markdown source.
 */

export const DATABASE_BLOCK_INFO = 'notacion-database';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A database embedded in a note, with the source range of its whole fence. */
export interface DatabaseBlock {
  databaseId: string;
  /** Offset of the opening fence line. */
  from: number;
  /** End of the closing fence line (its newline excluded). */
  to: number;
}

export function isDatabaseId(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/** The Markdown source that embeds `databaseId` (no trailing newline). */
export function buildDatabaseBlock(databaseId: string): string {
  return `\`\`\`${DATABASE_BLOCK_INFO}\n${databaseId}\n\`\`\``;
}

const OPENING_FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/**
 * The database id when `fence` is exactly one well-formed database fence
 * (opening line, one id line, closing fence), otherwise `null`.
 */
export function parseDatabaseFence(fence: string): string | null {
  const lines = fence.replace(/\r\n?/g, '\n').split('\n');
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
    lines.pop();
  }
  if (lines.length !== 3) {
    return null;
  }
  const opening = OPENING_FENCE.exec(lines[0]);
  if (!opening || opening[2].trim() !== DATABASE_BLOCK_INFO) {
    return null;
  }
  const marker = opening[1];
  const closing = new RegExp(`^ {0,3}${marker[0]}{${marker.length},}\\s*$`);
  if (!closing.test(lines[2])) {
    return null;
  }
  const databaseId = lines[1].trim();
  return isDatabaseId(databaseId) ? databaseId.toLowerCase() : null;
}

/**
 * Every database block in `source`, in order. Any other fenced code is
 * skipped as a whole, so a `notacion-database` fence inside another fence
 * is not a database.
 */
export function findDatabaseBlocks(source: string): DatabaseBlock[] {
  const lines = source.split('\n');
  const blocks: DatabaseBlock[] = [];
  let offset = 0;
  let index = 0;
  while (index < lines.length) {
    const opening = OPENING_FENCE.exec(lines[index]);
    if (!opening) {
      offset += lines[index].length + 1;
      index += 1;
      continue;
    }
    const marker = opening[1];
    const closing = new RegExp(`^ {0,3}${marker[0]}{${marker.length},}\\s*$`);
    let end = index + 1;
    while (end < lines.length && !closing.test(lines[end])) {
      end += 1;
    }
    if (end >= lines.length) {
      break;
    }
    const fenceLines = lines.slice(index, end + 1);
    const fenceText = fenceLines.join('\n');
    const databaseId = parseDatabaseFence(fenceText);
    if (databaseId) {
      blocks.push({
        databaseId,
        from: offset,
        to: offset + fenceText.length
      });
    }
    for (let line = index; line <= end; line += 1) {
      offset += lines[line].length + 1;
    }
    index = end + 1;
  }
  return blocks;
}
