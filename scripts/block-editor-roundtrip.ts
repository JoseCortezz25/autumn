/**
 * Round-trips every note of the app database through the block editor's
 * Markdown model and reports whether each one comes back byte for byte.
 *
 *   bun scripts/block-editor-roundtrip.ts           # summary
 *   bun scripts/block-editor-roundtrip.ts --stats   # + block kind counts
 *
 * The database is opened READ-ONLY (and `query_only`), from `NOTACION_DB_PATH`
 * or the app's own data directory, like the MCP server. Output is limited to
 * counts and note ids: titles and content are never printed.
 *
 * Checks per note (a note is "identical" when all pass):
 * 1. `joinSegments(segmentMarkdown(content)) === content`.
 * 2. Loaded as block-editor nodes and written back untouched: same bytes.
 * 3. Every block rendered again by a renderer that reproduces its source
 *    (new node objects, no source reuse): same bytes, i.e. the separators,
 *    blank lines and trailing text are kept. Skipped for mixed line endings.
 * Phase 2 adds the real Tiptap parse/serialize to this list.
 */
import { Database } from 'bun:sqlite';
import { resolveDatabasePath } from '../mcp/src/db/database-path';
import {
  LAYOUT_ENTRY_TYPES,
  createBlockSourceMap,
  layoutBlocks,
  serializeBlocks
} from '../src/features/notes/block-editor/markdown/block-source-map';
import {
  joinSegments,
  segmentMarkdown
} from '../src/features/notes/block-editor/markdown/markdown-segmenter';

interface ScriptNode {
  isSpacer: boolean;
  markdown: string;
}

interface NoteRow {
  id: string;
  content: string;
}

function differingLines(expected: string, actual: string): number {
  const left = expected.split('\n');
  const right = actual.split('\n');
  let count = 0;
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    if (left[index] !== right[index]) {
      count += 1;
    }
  }
  return count;
}

function hasUniformLineEndings(source: string): boolean {
  const breaks = source.split('\n').length - 1;
  const crlf = source.split('\r\n').length - 1;
  return crlf === 0 || crlf === breaks;
}

/** The first output that differs from `content`, or `null` when all match. */
function roundTrip(content: string): string | null {
  const segmented = segmentMarkdown(content);
  const joined = joinSegments(segmented);
  if (joined !== content) {
    return joined;
  }
  const nodes: ScriptNode[] = layoutBlocks(segmented).map(entry =>
    entry.type === LAYOUT_ENTRY_TYPES.block
      ? { isSpacer: false, markdown: entry.block.source }
      : { isSpacer: true, markdown: '' }
  );
  const sourceMap = createBlockSourceMap(segmented, nodes);
  const options = {
    isSpacer: (node: ScriptNode) => node.isSpacer,
    renderBlock: (node: ScriptNode) => node.markdown
  };
  const untouched = serializeBlocks(nodes, sourceMap, options);
  if (untouched !== content) {
    return untouched;
  }
  if (!hasUniformLineEndings(content)) {
    return null;
  }
  const rerendered = serializeBlocks(
    nodes.map(node => ({ ...node })),
    sourceMap,
    options
  );
  return rerendered === content ? null : rerendered;
}

function increment(counts: Map<string, number>, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

function printCounts(label: string, counts: Map<string, number>): void {
  console.log(label);
  for (const [key, count] of [...counts].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${key}: ${count}`);
  }
}

function main(): void {
  const isStats = process.argv.includes('--stats');
  const path = resolveDatabasePath();
  let database: Database;
  try {
    database = new Database(path, { readonly: true });
  } catch {
    console.log('Database not found or not readable (set NOTACION_DB_PATH).');
    process.exit(1);
  }
  database.exec('PRAGMA query_only = ON');
  const rows = database
    .query<NoteRow, []>('SELECT id, content FROM notes ORDER BY id')
    .all();
  database.close();

  let identical = 0;
  const mismatches: Array<{ id: string; lines: number }> = [];
  const kinds = new Map<string, number>();
  const features = new Map<string, number>();
  let crlfNotes = 0;
  for (const row of rows) {
    const output = roundTrip(row.content);
    if (output === null) {
      identical += 1;
    } else {
      mismatches.push({
        id: row.id,
        lines: differingLines(row.content, output)
      });
    }
    if (isStats) {
      const segmented = segmentMarkdown(row.content);
      if (row.content.includes('\r\n')) {
        crlfNotes += 1;
      }
      for (const block of segmented.blocks) {
        increment(kinds, block.kind);
        for (const feature of block.features) {
          increment(features, feature);
        }
      }
    }
  }

  console.log(`Total notes: ${rows.length}`);
  console.log(`Identical: ${identical}`);
  console.log(`Mismatches: ${mismatches.length}`);
  for (const mismatch of mismatches) {
    console.log(`  ${mismatch.id}: ${mismatch.lines} differing lines`);
  }
  if (isStats) {
    console.log(`Notes with CRLF line breaks: ${crlfNotes}`);
    printCounts('Blocks by kind:', kinds);
    printCounts('Blocks by feature:', features);
  }
}

main();
