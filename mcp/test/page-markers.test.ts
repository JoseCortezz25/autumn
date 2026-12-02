import type { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { openDatabase } from '../src/db/connection';
import { NoteRepository } from '../src/features/notes/note-repository';
import {
  createNote,
  deleteNote,
  getNote,
  moveNoteToParent,
  updateNote
} from '../src/features/notes/note-service';
import type { Note } from '../src/features/notes/note-domain';
import {
  appendPageMarker,
  pageMarker,
  pageMarkerIds,
  parsePageMarkerLine,
  removePageMarkers
} from '../src/features/notes/page-markers';
import { MAX_NOTE_CONTENT_BYTES } from '../src/shared/contract';
import type { TempDatabase } from './test-database';
import { createTempDatabase } from './test-database';

const editSchema = z.array(
  z.object({
    name: z.string(),
    content: z.string(),
    id: z.string(),
    expected: z.string().nullable()
  })
);

const vectorsSchema = z.object({
  parse: z.array(
    z.object({ name: z.string(), line: z.string(), id: z.string().nullable() })
  ),
  ids: z.array(
    z.object({
      name: z.string(),
      content: z.string(),
      ids: z.array(z.string())
    })
  ),
  append: editSchema,
  remove: editSchema
});

/** Same file the Rust core and the editor are tested against. */
const vectors = vectorsSchema.parse(
  JSON.parse(
    readFileSync(
      resolve(import.meta.dir, '../../docs/contracts/page-marker-vectors.json'),
      'utf8'
    )
  )
);

describe('shared page marker vectors (contract §13)', () => {
  test.each(vectors.parse.map(item => [item.name, item] as const))(
    'parse: %s',
    (_name, item) => {
      expect(parsePageMarkerLine(item.line)).toBe(item.id);
    }
  );

  test.each(vectors.ids.map(item => [item.name, item] as const))(
    'ids: %s',
    (_name, item) => {
      expect(pageMarkerIds(item.content)).toEqual(item.ids);
    }
  );

  test.each(vectors.append.map(item => [item.name, item] as const))(
    'append: %s',
    (_name, item) => {
      expect(appendPageMarker(item.content, item.id)).toBe(item.expected);
    }
  );

  test.each(vectors.remove.map(item => [item.name, item] as const))(
    'remove: %s',
    (_name, item) => {
      expect(removePageMarkers(item.content, item.id)).toBe(item.expected);
    }
  );
});

describe('page marker sync (contract §13)', () => {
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

  function page(title: string, content = '', parent?: Note): Note {
    return createNote(notes, {
      title,
      content,
      parentId: parent?.id ?? null
    });
  }

  function reload(note: Note): Note {
    return getNote(notes, note.id);
  }

  test('create_note with a parent appends the marker to the parent', () => {
    const host = page('Host', 'Intro');
    const child = page('Child', '', host);
    const after = reload(host);
    expect(after.content).toBe(`Intro\n\n${pageMarker(child.id)}`);
    expect(after.version).toBe(host.version + 1);
    expect(child.version).toBe(1);
    expect(page('Top').version).toBe(1);
  });

  test('move_note_to_parent moves the marker and detaching removes it', () => {
    const first = page('First', 'One');
    const second = page('Second', 'Two');
    const child = page('Child', '', first);
    const firstBefore = reload(first);

    const moved = moveNoteToParent(notes, child.id, child.version, second.id);
    expect(reload(first)).toMatchObject({
      content: 'One',
      version: firstBefore.version + 1
    });
    const secondAfter = reload(second);
    expect(secondAfter).toMatchObject({
      content: `Two\n\n${pageMarker(child.id)}`,
      version: second.version + 1
    });

    moveNoteToParent(notes, child.id, moved.version, null);
    expect(reload(second)).toMatchObject({
      content: 'Two',
      version: secondAfter.version + 1
    });
  });

  test('a failed move leaves both parents unchanged', () => {
    const first = page('First', 'One');
    const second = page('Second', 'Two');
    const child = page('Child', '', first);
    const firstBefore = reload(first);
    expect(() => moveNoteToParent(notes, child.id, 9, second.id)).toThrow();
    expect(reload(first).version).toBe(firstBefore.version);
    expect(reload(second).content).toBe('Two');
  });

  test('delete_note removes the marker and cascades to the subtree', () => {
    const host = page('Host', 'Intro');
    const child = page('Child', '', host);
    const grandchild = page('Grandchild', '', child);
    const sibling = page('Sibling', '', host);
    const before = reload(host);
    expect(before.content).toBe(
      `Intro\n\n${pageMarker(child.id)}\n\n${pageMarker(sibling.id)}`
    );

    deleteNote(notes, child.id);
    expect(reload(host)).toMatchObject({
      content: `Intro\n\n${pageMarker(sibling.id)}`,
      version: before.version + 1
    });
    expect(notes.get(grandchild.id)).toBeNull();
  });

  test('deleting a page whose marker is already gone keeps the parent version', () => {
    const host = page('Host', 'Intro');
    const child = page('Child', '', host);
    const saved = updateNote(notes, {
      noteId: host.id,
      content: 'Intro',
      expectedVersion: reload(host).version
    });
    deleteNote(notes, child.id);
    expect(reload(host).version).toBe(saved.version);
  });

  test('a parent at the content limit keeps its content', () => {
    const host = page('Host', 'x'.repeat(MAX_NOTE_CONTENT_BYTES));
    const child = page('Child', '', host);
    expect(child.parentId).toBe(host.id);
    expect(reload(host).version).toBe(host.version);
  });
});
