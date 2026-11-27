import type { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { openDatabase } from '../src/db/connection';
import type { Note } from '../src/features/notes/note-domain';
import {
  extractLinks,
  normalizeLinkKey,
  rewriteLinks,
  snippetAround
} from '../src/features/notes/note-links';
import { isColumnFenceLine } from '../src/features/notes/column-fences';
import { NoteRepository } from '../src/features/notes/note-repository';
import {
  appendToNote,
  createNote,
  deleteNote,
  getBacklinks,
  getNote,
  getNoteGraph,
  updateNote
} from '../src/features/notes/note-service';
import { AppError } from '../src/shared/app-error';
import { MAX_LINKS_PER_NOTE } from '../src/shared/contract';
import type { TempDatabase } from './test-database';
import { createTempDatabase } from './test-database';

const vectorsSchema = z.object({
  extract: z.array(
    z.object({
      name: z.string(),
      content: z.string(),
      links: z.array(
        z.object({
          raw: z.string(),
          target: z.string(),
          alias: z.string().nullable()
        })
      )
    })
  ),
  normalize: z.array(z.object({ input: z.string(), key: z.string() })),
  rewrite: z.array(
    z.object({
      name: z.string(),
      content: z.string(),
      oldTitle: z.string(),
      newTitle: z.string(),
      expected: z.string()
    })
  )
});

/** Same file the Rust core and the editor are tested against. */
const vectors = vectorsSchema.parse(
  JSON.parse(
    readFileSync(
      resolve(import.meta.dir, '../../docs/contracts/wikilink-vectors.json'),
      'utf8'
    )
  )
);

describe('shared wiki-link vectors (contract §9)', () => {
  test.each(vectors.extract.map(item => [item.name, item] as const))(
    'extract: %s',
    (_name, item) => {
      expect(
        extractLinks(item.content).map(link => ({
          raw: item.content.slice(link.from, link.to),
          target: link.target,
          alias: link.alias
        }))
      ).toEqual(item.links);
    }
  );

  test('normalize', () => {
    for (const item of vectors.normalize) {
      expect(normalizeLinkKey(item.input)).toBe(item.key);
    }
  });

  test.each(vectors.rewrite.map(item => [item.name, item] as const))(
    'rewrite: %s',
    (_name, item) => {
      expect(rewriteLinks(item.content, item.oldTitle, item.newTitle)).toBe(
        item.expected
      );
    }
  );

  test('snippets leave out the fence lines of column layouts (same as Rust)', () => {
    const content =
      ':::: columns\r\n::: {.column width="40%"}\r\nLeft with [[Target]]\r\n:::\r\n::: column\r\nRight\r\n:::\r\n::::\r\n';
    const [link] = extractLinks(content);
    expect(link).toBeDefined();
    if (link) {
      expect(snippetAround(content, link.from, link.to)).toBe(
        'Left with [[Target]] Right'
      );
    }
    // Other colon lines are text.
    const other = '::: note\n[[A]] and a::: b\n';
    const [second] = extractLinks(other);
    if (second) {
      expect(snippetAround(other, second.from, second.to)).toBe(
        '::: note [[A]] and a::: b'
      );
    }
  });

  test('column fence lines follow the editor grammar (same as Rust)', () => {
    for (const line of [
      ':::',
      '::::::  ',
      ':::: columns',
      '::: {.columns}',
      '::: column',
      ':::column',
      '::: { .column }',
      '::: {.column width="40%"}',
      '::: {.column width=12.5%}'
    ]) {
      expect(isColumnFenceLine(line)).toBe(true);
    }
    for (const line of [
      '::',
      ' :::',
      '::: note',
      '::: {.column width="5cm"}',
      '::: {.columns .wide}',
      '::: {.column width="1000%"}',
      '::: column x'
    ]) {
      expect(isColumnFenceLine(line)).toBe(false);
    }
  });

  test('snippets are bounded in characters', () => {
    const content = `${'é'.repeat(70)}[[A]]`;
    const [link] = extractLinks(content);
    expect(link).toBeDefined();
    if (link) {
      expect(snippetAround(content, link.from, link.to)).toBe(
        `…${'é'.repeat(60)}[[A]]`
      );
    }
  });
});

let temp: TempDatabase;
let database: Database;
let notes: NoteRepository;

beforeEach(() => {
  temp = createTempDatabase();
  database = openDatabase(temp.path);
  notes = new NoteRepository(database);
});

afterEach(() => {
  database.close();
  temp.cleanup();
});

interface IndexRow {
  position: number;
  target_title: string;
  target_key: string;
  alias: string | null;
}

function indexRows(noteId: string): IndexRow[] {
  return database
    .query<IndexRow, [string]>(
      'SELECT position, target_title, target_key, alias FROM note_links ' +
        'WHERE source_note_id = ? ORDER BY position'
    )
    .all(noteId);
}

function titleKey(noteId: string): string | undefined {
  return database
    .query<{ title_key: string }, [string]>(
      'SELECT title_key FROM notes WHERE id = ?'
    )
    .get(noteId)?.title_key;
}

async function tick(): Promise<void> {
  await Bun.sleep(3);
}

function rename(note: Note, title: string): Note {
  return updateNote(notes, {
    noteId: note.id,
    expectedVersion: note.version,
    title
  });
}

describe('link index maintenance (contract §9.3)', () => {
  test('create, update and append rebuild the index exactly like Rust', () => {
    const note = createNote(notes, {
      title: '  Café Notes ',
      content: 'See [[Alpha]] and [[ beta | B ]] and `[[code]]`'
    });
    expect(titleKey(note.id)).toBe('café notes');
    expect(indexRows(note.id)).toEqual([
      { position: 0, target_title: 'Alpha', target_key: 'alpha', alias: null },
      { position: 1, target_title: 'beta', target_key: 'beta', alias: 'B' }
    ]);

    const updated = updateNote(notes, {
      noteId: note.id,
      expectedVersion: 1,
      content: '[[Gamma]]'
    });
    expect(indexRows(note.id).map(row => row.target_key)).toEqual(['gamma']);

    appendToNote(notes, note.id, '[[Delta|d]]');
    expect(indexRows(note.id).map(row => row.target_key)).toEqual([
      'gamma',
      'delta'
    ]);

    updateNote(notes, {
      noteId: note.id,
      expectedVersion: updated.version + 1,
      title: 'RENAMED'
    });
    expect(titleKey(note.id)).toBe('renamed');

    deleteNote(notes, note.id);
    expect(indexRows(note.id)).toEqual([]);
  });

  test('indexes at most the first 1000 links but keeps the content', () => {
    const content = Array.from(
      { length: MAX_LINKS_PER_NOTE + 10 },
      (_, index) => `[[N${index}]]`
    ).join(' ');
    const note = createNote(notes, { title: 'Many', content });
    expect(getNote(notes, note.id).content).toBe(content);
    expect(indexRows(note.id)).toHaveLength(MAX_LINKS_PER_NOTE);
  });
});

describe('rename propagation (contract §9.4)', () => {
  test('rewrites resolved links in other notes, bumping their version', async () => {
    const target = createNote(notes, {
      title: 'Project',
      content: 'self [[Project]]'
    });
    await tick();
    const linking = createNote(notes, {
      title: 'Daily',
      content:
        'See [[project|the plan]] and [[Project]] but `[[Project]]` stays.'
    });
    const unrelated = createNote(notes, {
      title: 'Other',
      content: '[[Elsewhere]]'
    });

    rename(target, 'Roadmap 2025');

    const after = getNote(notes, linking.id);
    expect(after.content).toBe(
      'See [[Roadmap 2025|the plan]] and [[Roadmap 2025]] but `[[Project]]` stays.'
    );
    expect(after.version).toBe(linking.version + 1);
    expect(getNote(notes, target.id).content).toBe('self [[Project]]');
    expect(getNote(notes, unrelated.id)).toEqual(unrelated);
    expect(indexRows(linking.id).map(row => row.target_key)).toEqual([
      'roadmap 2025',
      'roadmap 2025'
    ]);

    // Agents holding the old version get the normal conflict.
    expect(() =>
      updateNote(notes, {
        noteId: linking.id,
        expectedVersion: linking.version,
        content: 'stale'
      })
    ).toThrow(AppError);
  });

  test('only links that resolved to the renamed note are rewritten', async () => {
    createNote(notes, { title: 'Ideas' });
    await tick();
    const newer = createNote(notes, { title: 'ideas' });
    await tick();
    const linking = createNote(notes, { title: 'Links', content: '[[Ideas]]' });
    rename(newer, 'Brainstorm');
    expect(getNote(notes, linking.id)).toEqual(linking);

    const draft = createNote(notes, { title: 'Draft' });
    await tick();
    const linkingDraft = createNote(notes, {
      title: 'M',
      content: '[[Draft]]'
    });
    rename(draft, 'Ideas');
    expect(getNote(notes, linkingDraft.id)).toEqual(linkingDraft);

    const solo = createNote(notes, { title: 'Solo' });
    const linkingSolo = createNote(notes, { title: 'R', content: '[[Solo]]' });
    rename(solo, 'SOLO');
    expect(getNote(notes, linkingSolo.id)).toEqual(linkingSolo);

    const piped = createNote(notes, { title: 'Piped' });
    const linkingPiped = createNote(notes, {
      title: 'P',
      content: '[[Piped]]'
    });
    rename(piped, 'A|B');
    expect(getNote(notes, linkingPiped.id)).toEqual(linkingPiped);
  });

  test('a failed update rewrites nothing', () => {
    const target = createNote(notes, { title: 'Alpha' });
    const linking = createNote(notes, { title: 'Beta', content: '[[Alpha]]' });
    expect(() =>
      updateNote(notes, {
        noteId: target.id,
        expectedVersion: 7,
        title: 'Gamma'
      })
    ).toThrow(AppError);
    expect(getNote(notes, linking.id)).toEqual(linking);
  });
});

describe('backlinks and graph (contract §9.5)', () => {
  test('resolve at query time, with ghosts and neighbourhoods', async () => {
    const alpha = createNote(notes, {
      title: 'Alpha',
      content: '[[Beta]] [[Ghost|boo]] [[Alpha]] [[beta]]'
    });
    await tick();
    const beta = createNote(notes, {
      title: 'Beta',
      content: 'Back to [[alpha]]. Then [[Gamma]].'
    });
    await tick();
    const gamma = createNote(notes, { title: 'Gamma', content: '' });
    const lonely = createNote(notes, { title: 'Lonely' });

    const backlinks = getBacklinks(notes, beta.id);
    expect(backlinks.map(item => [item.note.id, item.linkCount])).toEqual([
      [alpha.id, 2]
    ]);
    expect(backlinks[0]?.snippet).toContain('[[Beta]]');
    expect(getBacklinks(notes, lonely.id)).toEqual([]);

    const graph = getNoteGraph(notes);
    expect(graph.nodes).toHaveLength(5);
    const ghost = graph.nodes.find(node => node.kind === 'ghost');
    expect(ghost).toMatchObject({
      id: 'ghost:ghost',
      title: 'Ghost',
      degree: 1
    });
    expect(graph.edges).toHaveLength(3);
    expect(graph.nodes.find(node => node.id === beta.id)?.degree).toBe(2);
    expect(graph.nodes.find(node => node.id === lonely.id)?.degree).toBe(0);

    const local = getNoteGraph(notes, { noteId: gamma.id, depth: 1 });
    expect(local.nodes.map(node => node.id).sort()).toEqual(
      [beta.id, gamma.id].sort()
    );
    const wider = getNoteGraph(notes, { noteId: gamma.id, depth: 2 });
    expect(wider.nodes.map(node => node.id).sort()).toEqual(
      [alpha.id, beta.id, gamma.id].sort()
    );

    deleteNote(notes, beta.id);
    const afterDelete = getNoteGraph(notes);
    expect(afterDelete.nodes.some(node => node.id === 'ghost:beta')).toBe(true);
  });

  test('validates graph and backlink input', () => {
    const note = createNote(notes, { title: 'X' });
    expect(() => getNoteGraph(notes, { depth: 1 })).toThrow(AppError);
    expect(() => getNoteGraph(notes, { noteId: note.id, depth: 0 })).toThrow(
      AppError
    );
    expect(() => getNoteGraph(notes, { noteId: note.id, depth: 4 })).toThrow(
      AppError
    );
    expect(() => getNoteGraph(notes, { noteId: crypto.randomUUID() })).toThrow(
      /does not exist/
    );
    expect(() => getBacklinks(notes, 'nope')).toThrow(/not valid/);
  });
});
