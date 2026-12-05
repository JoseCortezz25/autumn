import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MEETING_NOTES_ISSUES,
  createMeetingNotesDrafts
} from './meeting-notes-drafts';
import type { SaveMeetingNotes as SaveNotes } from './meeting-notes-drafts';

const ID = 'meeting-1';

interface Saved {
  notes: string;
  notesVersion: number;
}

type SaveMeetingNotes = SaveNotes<Saved>;

function drafts(save: SaveMeetingNotes) {
  return createMeetingNotesDrafts({
    save,
    isConflict: error => error === 'conflict',
    isGone: error => error === 'gone',
    maxBytes: 8,
    delayMs: 600
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('meeting notes drafts', () => {
  it('debounces edits into one save over the revision the edit started from', async () => {
    const save = vi.fn<SaveMeetingNotes>(async (_id, notes) => ({
      notes,
      notesVersion: 5
    }));
    const store = drafts(save);
    store.edit(ID, 'a', 4);
    store.edit(ID, 'ab', 4);
    await vi.runAllTimersAsync();
    expect(save).toHaveBeenCalledExactlyOnceWith(ID, 'ab', 4);
    expect(store.draft(ID)).toBeUndefined();
  });

  it('never sends text over the byte limit and keeps it until it is shorter', async () => {
    const save = vi.fn<SaveMeetingNotes>(async (_id, notes) => ({
      notes,
      notesVersion: 2
    }));
    const store = drafts(save);
    store.edit(ID, 'ñññññ', 1);
    await vi.runAllTimersAsync();
    expect(save).not.toHaveBeenCalled();
    expect(store.draft(ID)).toEqual({
      text: 'ñññññ',
      baseVersion: 1,
      issue: MEETING_NOTES_ISSUES.tooLong
    });
    store.edit(ID, 'ñ', 1);
    await vi.runAllTimersAsync();
    expect(save).toHaveBeenCalledExactlyOnceWith(ID, 'ñ', 1);
  });

  it('keeps a failed draft and retries it on the next flush', async () => {
    const save = vi
      .fn<SaveMeetingNotes>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ notes: 'x', notesVersion: 2 });
    const store = drafts(save);
    store.edit(ID, 'x', 1);
    await store.flush(ID);
    expect(store.draft(ID)?.issue).toBe(MEETING_NOTES_ISSUES.saveFailed);
    await store.flush(ID);
    expect(save).toHaveBeenCalledTimes(2);
    expect(store.draft(ID)).toBeUndefined();
  });

  it('stops saving after a conflict until reload, then starts over', async () => {
    const save = vi
      .fn<SaveMeetingNotes>()
      .mockRejectedValueOnce('conflict')
      .mockResolvedValueOnce({ notes: 'new', notesVersion: 3 });
    const store = drafts(save);
    store.edit(ID, 'mine', 1);
    await store.flush(ID);
    store.edit(ID, 'mine 2', 1);
    await store.flush(ID);
    expect(save).toHaveBeenCalledTimes(1);
    expect(store.draft(ID)).toEqual({
      text: 'mine 2',
      baseVersion: 1,
      issue: MEETING_NOTES_ISSUES.conflict
    });
    store.reload(ID);
    expect(store.draft(ID)).toBeUndefined();
    store.edit(ID, 'new', 2);
    await store.flush(ID);
    expect(save).toHaveBeenLastCalledWith(ID, 'new', 2);
  });

  it('notifies the subscribers of that meeting only', async () => {
    const store = drafts(vi.fn<SaveMeetingNotes>());
    const mine = vi.fn();
    const other = vi.fn();
    store.subscribe(ID, mine);
    store.subscribe('meeting-2', other);
    store.edit(ID, 'a', 1);
    expect(mine).toHaveBeenCalled();
    expect(other).not.toHaveBeenCalled();
  });

  it('keeps nothing of a meeting once its draft is saved or dropped', async () => {
    const save = vi.fn<SaveMeetingNotes>(async (_id, notes) => ({
      notes,
      notesVersion: 2
    }));
    const store = drafts(save);
    store.edit(ID, 'saved', 1);
    store.edit('meeting-2', 'dropped', 1);
    await store.flush(ID);
    store.reload('meeting-2');
    expect(store.size()).toBe(0);
  });

  it('hands what a save stored to the handlers of that meeting', async () => {
    const save = vi.fn<SaveMeetingNotes>(async (_id, notes) => ({
      notes,
      notesVersion: 2
    }));
    const store = drafts(save);
    const mine = vi.fn();
    const other = vi.fn();
    const stop = store.onSaved(ID, mine);
    store.onSaved('meeting-2', other);
    store.edit(ID, 'x', 1);
    await store.flush(ID);
    expect(mine).toHaveBeenCalledExactlyOnceWith({
      notes: 'x',
      notesVersion: 2
    });
    expect(other).not.toHaveBeenCalled();
    stop();
    store.edit(ID, 'y', 2);
    await store.flush(ID);
    expect(mine).toHaveBeenCalledTimes(1);
  });

  it('flushAll retries every failed draft but leaves a conflict alone', async () => {
    const save = vi
      .fn<SaveMeetingNotes>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce('conflict')
      .mockImplementation(async (_id, notes) => ({ notes, notesVersion: 2 }));
    const store = drafts(save);
    store.edit(ID, 'failed', 1);
    await store.flush(ID);
    store.edit('meeting-2', 'theirs', 1);
    await store.flush('meeting-2');
    await store.flushAll();
    expect(save).toHaveBeenCalledTimes(3);
    expect(save).toHaveBeenLastCalledWith(ID, 'failed', 1);
    expect(store.draft(ID)).toBeUndefined();
    expect(store.draft('meeting-2')?.issue).toBe(MEETING_NOTES_ISSUES.conflict);
  });

  it('exposes the save in flight of a meeting until it settles', async () => {
    let finish: (saved: Saved) => void = () => undefined;
    const save = vi.fn<SaveMeetingNotes>(
      () => new Promise<Saved>(done => (finish = done))
    );
    const store = drafts(save);
    expect(store.saving(ID)).toBeUndefined();
    store.edit(ID, 'x', 1);
    const flushed = store.flush(ID);
    const saving = store.saving(ID);
    expect(saving).toBeInstanceOf(Promise);
    expect(store.saving('meeting-2')).toBeUndefined();
    finish({ notes: 'x', notesVersion: 2 });
    await saving;
    await flushed;
    expect(store.saving(ID)).toBeUndefined();
  });

  it('drops a draft whose meeting no longer exists', async () => {
    const save = vi.fn<SaveMeetingNotes>().mockRejectedValue('gone');
    const store = drafts(save);
    const listener = vi.fn();
    store.subscribe(ID, listener);
    store.edit(ID, 'x', 1);
    await store.flush(ID);
    expect(store.draft(ID)).toBeUndefined();
    expect(store.size()).toBe(0);
    expect(listener).toHaveBeenCalledTimes(2);
    await store.flushAll();
    expect(save).toHaveBeenCalledTimes(1);
  });
});
