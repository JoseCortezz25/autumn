import type { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { openDatabase } from '../src/db/connection';
import { GroupRepository } from '../src/features/groups/group-repository';
import { createGroup, deleteGroup } from '../src/features/groups/group-service';
import { NoteRepository } from '../src/features/notes/note-repository';
import {
  appendToNote,
  createNote,
  deleteNote,
  getNote,
  listNotes,
  moveNoteToGroup,
  pinNote,
  searchNotes,
  setNoteIcon,
  unpinNote,
  updateNote
} from '../src/features/notes/note-service';
import type { ErrorCode } from '../src/shared/app-error';
import { AppError } from '../src/shared/app-error';
import {
  DEFAULT_NOTE_TITLE,
  DEFAULT_RANDOM_NOTE_ICONS,
  MAX_NOTE_CONTENT_BYTES,
  MAX_NOTE_TITLE_CHARS,
  MAX_SEARCH_QUERY_CHARS,
  RANDOM_NOTE_ICON_COLORS
} from '../src/shared/contract';
import type { TempDatabase } from './test-database';
import { createTempDatabase } from './test-database';

let temp: TempDatabase;
let database: Database;
let notes: NoteRepository;
let groups: GroupRepository;

beforeEach(() => {
  temp = createTempDatabase();
  database = openDatabase(temp.path);
  notes = new NoteRepository(database);
  groups = new GroupRepository(database);
});

afterEach(() => {
  database.close();
  temp.cleanup();
});

function expectAppError(action: () => unknown, code: ErrorCode): AppError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    const appError = error as AppError;
    expect(appError.code).toBe(code);
    return appError;
  }
  throw new Error(`Expected an AppError with code ${code}`);
}

async function tick(): Promise<void> {
  await Bun.sleep(3);
}

describe('note validation (contract §3)', () => {
  test('create defaults the title and starts at version 1', () => {
    const note = createNote(notes, {});
    expect(note.title).toBe(DEFAULT_NOTE_TITLE);
    expect(note.content).toBe('');
    expect(note.version).toBe(1);
    expect(note.groupId).toBeNull();
    expect(note.createdAt).toBe(note.updatedAt);
    expect(createNote(notes, { title: '  \u3000 ' }).title).toBe(
      DEFAULT_NOTE_TITLE
    );
    expect(getNote(notes, note.id)).toEqual(note);
  });

  test('titles are trimmed, bounded in characters, and free of control chars', () => {
    expect(createNote(notes, { title: '  Shopping  ' }).title).toBe('Shopping');
    expect(
      createNote(notes, { title: '\u00e9'.repeat(MAX_NOTE_TITLE_CHARS) }).title
    ).toHaveLength(MAX_NOTE_TITLE_CHARS);
    expect(
      createNote(notes, { title: '\u{1F600}'.repeat(MAX_NOTE_TITLE_CHARS) })
        .title
    ).toBe('\u{1F600}'.repeat(MAX_NOTE_TITLE_CHARS));
    expectAppError(
      () => createNote(notes, { title: 'a'.repeat(MAX_NOTE_TITLE_CHARS + 1) }),
      'validation_failed'
    );
    expectAppError(
      () => createNote(notes, { title: 'line\nbreak' }),
      'validation_failed'
    );
    expectAppError(
      () => createNote(notes, { title: 'tab\there' }),
      'validation_failed'
    );
  });

  test('content is bounded in UTF-8 bytes and rejects NUL and lone surrogates', () => {
    expect(
      createNote(notes, { content: 'a'.repeat(MAX_NOTE_CONTENT_BYTES) }).content
    ).toHaveLength(MAX_NOTE_CONTENT_BYTES);
    expectAppError(
      () =>
        createNote(notes, { content: 'a'.repeat(MAX_NOTE_CONTENT_BYTES + 1) }),
      'validation_failed'
    );
    // 2 bytes per character: half the limit in characters is already too big.
    expectAppError(
      () =>
        createNote(notes, {
          content: '\u00e9'.repeat(MAX_NOTE_CONTENT_BYTES / 2 + 1)
        }),
      'validation_failed'
    );
    expectAppError(
      () => createNote(notes, { content: 'a\0b' }),
      'validation_failed'
    );
    expectAppError(
      () => createNote(notes, { content: 'broken \ud800 text' }),
      'validation_failed'
    );
  });

  test('ids must be UUIDs and are canonicalized', () => {
    const note = createNote(notes, { title: 'A' });
    expect(getNote(notes, note.id.toUpperCase()).id).toBe(note.id);
    expect(getNote(notes, `{${note.id}}`).id).toBe(note.id);
    expect(getNote(notes, note.id.replaceAll('-', '')).id).toBe(note.id);
    expectAppError(() => getNote(notes, '../etc/passwd'), 'validation_failed');
    expectAppError(() => getNote(notes, crypto.randomUUID()), 'not_found');
  });

  test('a referenced group must exist', () => {
    expectAppError(
      () => createNote(notes, { groupId: crypto.randomUUID() }),
      'not_found'
    );
    expectAppError(
      () => createNote(notes, { groupId: 'nope' }),
      'validation_failed'
    );
    const group = createGroup(groups, 'Work');
    expect(createNote(notes, { groupId: group.id }).groupId).toBe(group.id);
  });
});

describe('note CRUD and optimistic concurrency', () => {
  test('update bumps version and updated_at, keeps omitted fields', async () => {
    const note = createNote(notes, { title: 'Draft', content: 'one' });
    await tick();
    const renamed = updateNote(notes, {
      noteId: note.id,
      expectedVersion: 1,
      title: '  Final '
    });
    expect(renamed.version).toBe(2);
    expect(renamed.title).toBe('Final');
    expect(renamed.content).toBe('one');
    expect(renamed.updatedAt).toBeGreaterThan(note.updatedAt);
    expect(renamed.createdAt).toBe(note.createdAt);

    const rewritten = updateNote(notes, {
      noteId: note.id,
      expectedVersion: 2,
      content: 'two'
    });
    expect(rewritten.version).toBe(3);
    expect(rewritten.title).toBe('Final');
    expect(rewritten.content).toBe('two');
  });

  test('creates, reads and preserves text color spans byte for byte', () => {
    const content =
      'a =={red:text}budget line== b =={green}g== =={magenta:text}x==\n' +
      '| =={blue:text}cell== |\n| --- |\n';
    const note = createNote(notes, { content });
    expect(getNote(notes, note.id).content).toBe(content);
    const renamed = updateNote(notes, {
      noteId: note.id,
      expectedVersion: 1,
      title: 'Colors'
    });
    expect(renamed.content).toBe(content);
  });

  test('a stale expectedVersion is a conflict and writes nothing', () => {
    const note = createNote(notes, { content: 'original' });
    updateNote(notes, { noteId: note.id, expectedVersion: 1, content: 'v2' });
    const error = expectAppError(
      () =>
        updateNote(notes, {
          noteId: note.id,
          expectedVersion: 1,
          content: 'stale'
        }),
      'conflict'
    );
    expect(error.isRetryable).toBe(true);
    expect(error.message).not.toContain('stale');
    const stored = getNote(notes, note.id);
    expect(stored.content).toBe('v2');
    expect(stored.version).toBe(2);
  });

  test('update validates input before touching storage', () => {
    const note = createNote(notes, {});
    expectAppError(
      () =>
        updateNote(notes, { noteId: note.id, expectedVersion: 1, title: '  ' }),
      'validation_failed'
    );
    expectAppError(
      () =>
        updateNote(notes, { noteId: note.id, expectedVersion: 0, title: 'A' }),
      'validation_failed'
    );
    expectAppError(
      () => updateNote(notes, { noteId: note.id, expectedVersion: 1 }),
      'validation_failed'
    );
    expectAppError(
      () =>
        updateNote(notes, {
          noteId: crypto.randomUUID(),
          expectedVersion: 1,
          title: 'A'
        }),
      'not_found'
    );
    expect(getNote(notes, note.id).version).toBe(1);
  });

  test('delete removes the note and reports a missing one', () => {
    const note = createNote(notes, {});
    deleteNote(notes, note.id);
    expectAppError(() => getNote(notes, note.id), 'not_found');
    expectAppError(() => deleteNote(notes, note.id), 'not_found');
  });

  test('list orders by updated_at desc and filters by group', async () => {
    const work = createGroup(groups, 'Work');
    const first = createNote(notes, { title: 'First' });
    await tick();
    const second = createNote(notes, { title: 'Second', groupId: work.id });
    expect(listNotes(notes).map(n => n.id)).toEqual([second.id, first.id]);
    await tick();
    updateNote(notes, { noteId: first.id, expectedVersion: 1, content: 'x' });
    expect(listNotes(notes).map(n => n.id)).toEqual([first.id, second.id]);
    expect(listNotes(notes, { groupId: work.id }).map(n => n.id)).toEqual([
      second.id
    ]);
    expect(listNotes(notes, { isUngroupedOnly: true }).map(n => n.id)).toEqual([
      first.id
    ]);
    expect(listNotes(notes)[0]).not.toHaveProperty('content');
    expectAppError(
      () => listNotes(notes, { groupId: work.id, isUngroupedOnly: true }),
      'validation_failed'
    );
    expectAppError(
      () => listNotes(notes, { groupId: crypto.randomUUID() }),
      'not_found'
    );
  });
});

describe('move_note_to_group', () => {
  test('moves without bumping version and advances updated_at', async () => {
    const group = createGroup(groups, 'Work');
    const note = createNote(notes, {});
    await tick();
    const moved = moveNoteToGroup(notes, note.id, group.id);
    expect(moved.groupId).toBe(group.id);
    expect(moved.version).toBe(note.version);
    expect(moved.updatedAt).toBeGreaterThan(note.updatedAt);
    const ungrouped = moveNoteToGroup(notes, note.id, null);
    expect(ungrouped.groupId).toBeNull();
    expect(ungrouped.version).toBe(1);
    // A version read before the move is still valid for an update.
    expect(
      updateNote(notes, { noteId: note.id, expectedVersion: 1, title: 'B' })
        .version
    ).toBe(2);
  });

  test('reports a missing note or group', () => {
    const note = createNote(notes, {});
    expectAppError(
      () => moveNoteToGroup(notes, note.id, crypto.randomUUID()),
      'not_found'
    );
    expectAppError(
      () => moveNoteToGroup(notes, crypto.randomUUID(), null),
      'not_found'
    );
  });

  test('new and moved notes are listed first in their group (contract §3.1)', () => {
    const group = createGroup(groups, 'Work');
    const first = createNote(notes, { groupId: group.id });
    const second = createNote(notes, { groupId: group.id });
    const loose = createNote(notes, {});
    const manualOrder = (groupId: string | null): string[] =>
      database
        .query<{ id: string }, [string | null]>(
          'SELECT id FROM notes WHERE group_id IS ?1 AND parent_id IS NULL ' +
            'AND database_id IS NULL ORDER BY position ASC'
        )
        .all(groupId)
        .map(row => row.id);
    expect(manualOrder(group.id)).toEqual([second.id, first.id]);
    moveNoteToGroup(notes, loose.id, group.id);
    expect(manualOrder(group.id)).toEqual([loose.id, second.id, first.id]);
    // Editing never reorders.
    updateNote(notes, { noteId: first.id, expectedVersion: 1, content: 'x' });
    expect(manualOrder(group.id)).toEqual([loose.id, second.id, first.id]);
  });

  test('deleting a group ungroups its notes instead of deleting them', () => {
    const group = createGroup(groups, 'Temp');
    const note = createNote(notes, { groupId: group.id });
    deleteGroup(groups, group.id);
    expect(getNote(notes, note.id).groupId).toBeNull();
  });
});

describe('append_to_note', () => {
  test('appends on a new line and bumps version', () => {
    const empty = createNote(notes, {});
    expect(appendToNote(notes, empty.id, '- milk').content).toBe('- milk');
    const appended = appendToNote(notes, empty.id, '- eggs');
    expect(appended.content).toBe('- milk\n- eggs');
    expect(appended.version).toBe(3);
    const withNewline = createNote(notes, { content: 'line\n' });
    expect(appendToNote(notes, withNewline.id, 'next').content).toBe(
      'line\nnext'
    );
  });

  test('is atomic: an oversized result rolls back and leaves the note intact', () => {
    const note = createNote(notes, {
      content: 'a'.repeat(MAX_NOTE_CONTENT_BYTES - 1)
    });
    expectAppError(
      () => appendToNote(notes, note.id, 'bb'),
      'validation_failed'
    );
    const stored = getNote(notes, note.id);
    expect(stored.version).toBe(1);
    expect(stored.content).toHaveLength(MAX_NOTE_CONTENT_BYTES - 1);
  });

  test('never loses a write made between two appends from another connection', () => {
    const note = createNote(notes, { content: 'start' });
    const other = openDatabase(temp.path);
    try {
      appendToNote(new NoteRepository(other), note.id, 'from app');
      const result = appendToNote(notes, note.id, 'from agent');
      expect(result.content).toBe('start\nfrom app\nfrom agent');
      expect(result.version).toBe(3);
    } finally {
      other.close();
    }
  });

  test('rejects empty text, NUL, and missing notes', () => {
    const note = createNote(notes, {});
    expectAppError(() => appendToNote(notes, note.id, ''), 'validation_failed');
    expectAppError(
      () => appendToNote(notes, note.id, 'a\0'),
      'validation_failed'
    );
    expectAppError(
      () => appendToNote(notes, crypto.randomUUID(), 'x'),
      'not_found'
    );
  });
});

describe('search_notes', () => {
  beforeEach(() => {
    createNote(notes, { title: 'Groceries', content: 'milk and bread' });
    createNote(notes, { title: 'Plan', content: 'We are 100% done' });
    createNote(notes, { title: 'Other', content: 'snake_case and C:\\path' });
  });

  const titles = (query: string): string[] =>
    searchNotes(notes, query).map(result => result.title);

  test('matches title or content case-insensitively', () => {
    expect(titles('grocer')).toEqual(['Groceries']);
    expect(titles('MILK')).toEqual(['Groceries']);
  });

  test('treats %, _ and \\ literally (same escaping as Rust)', () => {
    expect(titles('0%')).toEqual(['Plan']);
    expect(titles('%')).toEqual(['Plan']);
    expect(titles('_')).toEqual(['Other']);
    expect(titles('e_c')).toEqual(['Other']);
    expect(titles('\\')).toEqual(['Other']);
    expect(titles('a_d')).toEqual([]);
  });

  test('an empty query lists all notes and long queries are rejected', () => {
    expect(titles('   ')).toHaveLength(3);
    expectAppError(
      () => searchNotes(notes, 'q'.repeat(MAX_SEARCH_QUERY_CHARS + 1)),
      'validation_failed'
    );
  });

  test('returns snippets, not full content', () => {
    const long = `${'intro '.repeat(100)}NEEDLE here${' outro'.repeat(100)}`;
    createNote(notes, { title: 'Long', content: long });
    const [result] = searchNotes(notes, 'needle');
    expect(result?.snippet).toContain('NEEDLE here');
    expect(result?.snippet?.startsWith('…')).toBe(true);
    expect(result?.snippet?.endsWith('…')).toBe(true);
    expect(result?.snippet?.length ?? 0).toBeLessThan(long.length);
    expect(result).not.toHaveProperty('content');
    const [titleOnly] = searchNotes(notes, 'groceries');
    expect(titleOnly?.snippet).toBeNull();
  });

  test('leaves the fence lines of column layouts out of snippets', () => {
    createNote(notes, {
      title: 'Layout',
      content:
        ':::: columns\n::: column\nLeft side\n:::\n::: column\nRight side\n:::\n::::\n'
    });
    const [result] = searchNotes(notes, 'right side');
    expect(result?.snippet).toBe('Left side Right side');
    // Matched only by a fence line: no excerpt to show.
    const [fenceOnly] = searchNotes(notes, 'columns');
    expect(fenceOnly?.title).toBe('Layout');
    expect(fenceOnly?.snippet).toBeNull();
  });
});

describe('note pins (contract §3.2)', () => {
  test('a new note is unpinned', () => {
    const note = createNote(notes, { title: 'Fresh' });
    expect(note.pinnedAt).toBeNull();
    expect(listNotes(notes)[0]?.pinnedAt).toBeNull();
  });

  test('pin keeps its first time and never touches version or updatedAt', async () => {
    const note = createNote(notes, { title: 'Keep' });
    await tick();
    const pinned = pinNote(notes, note.id);
    expect(pinned.pinnedAt).not.toBeNull();
    expect(pinned.pinnedAt ?? 0).toBeGreaterThanOrEqual(note.createdAt);
    expect([pinned.version, pinned.updatedAt]).toEqual([
      note.version,
      note.updatedAt
    ]);
    await tick();
    expect(pinNote(notes, note.id).pinnedAt).toBe(pinned.pinnedAt);
    expect(getNote(notes, note.id).pinnedAt).toBe(pinned.pinnedAt);
    expect(searchNotes(notes, 'Keep')[0]?.pinnedAt).toBe(pinned.pinnedAt);
  });

  test('unpin is idempotent and keeps version and updatedAt', () => {
    const note = createNote(notes, { title: 'Drop' });
    pinNote(notes, note.id);
    const unpinned = unpinNote(notes, note.id);
    expect(unpinned.pinnedAt).toBeNull();
    expect(unpinNote(notes, note.id).pinnedAt).toBeNull();
    expect([unpinned.version, unpinned.updatedAt]).toEqual([
      note.version,
      note.updatedAt
    ]);
  });

  test('a save with the version read before the pin still succeeds', () => {
    const note = createNote(notes, { title: 'Editing' });
    pinNote(notes, note.id);
    const saved = updateNote(notes, {
      noteId: note.id,
      expectedVersion: note.version,
      content: 'saved'
    });
    expect(saved.version).toBe(note.version + 1);
    expect(saved.pinnedAt).not.toBeNull();
  });

  test('pin and unpin validate the id and need an existing note', () => {
    for (const action of [pinNote, unpinNote]) {
      expectAppError(() => action(notes, 'nope'), 'validation_failed');
      expectAppError(() => action(notes, crypto.randomUUID()), 'not_found');
    }
  });

  test('deleting a note removes its pin', () => {
    const doomed = createNote(notes, { title: 'Doomed' });
    const kept = createNote(notes, { title: 'Kept' });
    pinNote(notes, doomed.id);
    pinNote(notes, kept.id);
    deleteNote(notes, doomed.id);
    expect(
      listNotes(notes)
        .filter(note => note.pinnedAt !== null)
        .map(note => note.id)
    ).toEqual([kept.id]);
    expectAppError(() => pinNote(notes, doomed.id), 'not_found');
  });

  test('creating a note assigns a random icon unless explicitly given', () => {
    const auto = createNote(notes, { title: 'Auto' });
    expect(auto.icon).not.toBeNull();
    expect(auto.iconColor).not.toBeNull();
    expect(DEFAULT_RANDOM_NOTE_ICONS as readonly string[]).toContain(
      auto.icon ?? ''
    );
    expect(RANDOM_NOTE_ICON_COLORS as readonly string[]).toContain(
      auto.iconColor ?? ''
    );

    const custom = createNote(notes, {
      title: 'Custom',
      icon: 'rocket-launch',
      iconColor: 'purple'
    });
    expect(custom.icon).toBe('rocket-launch');
    expect(custom.iconColor).toBe('purple');
  });

  test('setNoteIcon updates and clears without touching version or updatedAt', async () => {
    const note = createNote(notes, { title: 'Styled' });
    await tick();
    const updated = setNoteIcon(notes, note.id, 'compass', 'teal');
    expect(updated.icon).toBe('compass');
    expect(updated.iconColor).toBe('teal');
    expect([updated.version, updated.updatedAt]).toEqual([
      note.version,
      note.updatedAt
    ]);

    const cleared = setNoteIcon(notes, note.id, null, null);
    expect(cleared.icon).toBeNull();
    expect(cleared.iconColor).toBeNull();
    expect([cleared.version, cleared.updatedAt]).toEqual([
      note.version,
      note.updatedAt
    ]);

    expectAppError(
      () => setNoteIcon(notes, note.id, 'Bad Icon', 'blue'),
      'validation_failed'
    );
    expectAppError(
      () => setNoteIcon(notes, note.id, 'code', 'neon'),
      'validation_failed'
    );
    expectAppError(
      () => setNoteIcon(notes, crypto.randomUUID(), 'code', 'blue'),
      'not_found'
    );
  });
});
