import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MEETING_NOTES_ISSUES,
  createMeetingNotesDrafts
} from './meeting-notes-drafts';
import type { SaveMeetingNotes } from './meeting-notes-drafts';

const ID = 'meeting-1';

function drafts(save: SaveMeetingNotes) {
  return createMeetingNotesDrafts({
    save,
    isConflict: error => error === 'conflict',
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
    expect(store.entry(ID)).toEqual({
      draft: null,
      saved: { notes: 'ab', notesVersion: 5 }
    });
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
    expect(store.entry(ID)?.draft).toEqual({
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
    expect(store.entry(ID)?.draft?.issue).toBe(MEETING_NOTES_ISSUES.saveFailed);
    await store.flush(ID);
    expect(save).toHaveBeenCalledTimes(2);
    expect(store.entry(ID)?.draft).toBeNull();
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
    expect(store.entry(ID)?.draft).toEqual({
      text: 'mine 2',
      baseVersion: 1,
      issue: MEETING_NOTES_ISSUES.conflict
    });
    store.reload(ID);
    expect(store.entry(ID)).toBeUndefined();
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
});
