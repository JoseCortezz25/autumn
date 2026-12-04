// @vitest-environment happy-dom
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '@/shared/ipc/app-error';
import { ERROR_CODES } from '@/shared/ipc/contracts';
import type { MeetingDto } from '../api/meeting.contracts';
import * as client from '../api/meeting-client';
import { pendingEdits } from '@/shared/editing/pending-edits';
import {
  MEETING_NOTES_ISSUES,
  meetingNotesDrafts,
  useMeetingNotes
} from './use-meeting-notes';
import type { MeetingNotes } from './use-meeting-notes';

vi.mock('../api/meeting-client', () => ({
  updateMeetingNotes: vi.fn()
}));

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const update = vi.mocked(client.updateMeetingNotes);

/** Each test uses its own meeting: drafts are kept for the session. */
let meetingId = 'meeting-0';
let nextMeeting = 0;

function meetingWith(notes: string, notesVersion: number): MeetingDto {
  return {
    id: meetingId,
    title: 'Sync',
    status: 'draft',
    kind: 'virtual',
    startedAt: null,
    endedAt: null,
    noteId: 'note-1',
    notes,
    notesVersion,
    recordingFile: null,
    systemRecordingFile: null,
    activeMs: 0,
    runningSince: null,
    isMicrophoneMuted: false,
    isSystemMuted: false,
    createdAt: 0,
    updatedAt: 0,
    version: 1
  };
}

function conflict(): AppError {
  return new AppError({
    code: ERROR_CODES.conflict,
    message: 'changed',
    retryable: false,
    requestId: ''
  });
}

let host: HTMLDivElement;
let root: Root | null = null;
let current: MeetingNotes;

/** Like the block: shows a re-read meeting, and the meeting a save returns. */
function Probe({ meeting: given }: { meeting: MeetingDto }) {
  const [meeting, setMeeting] = useState(given);
  const [lastGiven, setLastGiven] = useState(given);
  if (given !== lastGiven) {
    setLastGiven(given);
    setMeeting(given);
  }
  current = useMeetingNotes(meeting, setMeeting, () => undefined);
  return null;
}

function unmount() {
  act(() => root?.unmount());
  root = null;
}

function render(meeting: MeetingDto) {
  act(() => {
    root ??= createRoot(host);
    root.render(<Probe meeting={meeting} />);
  });
}

async function settle() {
  await act(async () => {
    await vi.runAllTimersAsync();
  });
}

beforeEach(() => {
  nextMeeting += 1;
  meetingId = `meeting-${nextMeeting}`;
  vi.useFakeTimers();
  update.mockReset();
  host = document.createElement('div');
  document.body.append(host);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host.remove();
  vi.useRealTimers();
});

describe('useMeetingNotes', () => {
  it('saves after reload once the notes changed elsewhere during an edit', async () => {
    render(meetingWith('a', 1));
    act(() => current.onChange('mine'));
    // Another block saved meanwhile: the re-read brings version 2.
    render(meetingWith('theirs', 2));
    update.mockRejectedValueOnce(conflict());
    await settle();
    expect(current.issue).toBe(MEETING_NOTES_ISSUES.conflict);
    expect(current.text).toBe('mine');

    act(() => current.reload());
    expect(current.text).toBe('theirs');
    update.mockResolvedValueOnce(meetingWith('theirs, edited', 3));
    act(() => current.onChange('theirs, edited'));
    await settle();
    expect(update).toHaveBeenLastCalledWith(meetingId, 'theirs, edited', 2);
    expect(current.issue).toBeNull();
  });

  it('is saving from the first keystroke until the save lands, never with an issue', async () => {
    render(meetingWith('a', 1));
    expect(current.isSaving).toBe(false);
    update.mockResolvedValueOnce(meetingWith('ab', 2));
    act(() => current.onChange('ab'));
    expect(current.isSaving).toBe(true);
    await settle();
    expect(current.isSaving).toBe(false);

    update.mockRejectedValueOnce(conflict());
    act(() => current.onChange('abc'));
    await settle();
    expect(current.issue).toBe(MEETING_NOTES_ISSUES.conflict);
    expect(current.isSaving).toBe(false);
  });

  it('shows the saved meeting and types over its revision after a save', async () => {
    render(meetingWith('a', 1));
    update.mockResolvedValueOnce(meetingWith('b', 2));
    act(() => current.onChange('b'));
    await settle();
    expect(current.text).toBe('b');
    expect(meetingNotesDrafts.draft(meetingId)).toBeUndefined();
    update.mockResolvedValueOnce(meetingWith('bc', 3));
    act(() => current.onChange('bc'));
    await settle();
    expect(update).toHaveBeenLastCalledWith(meetingId, 'bc', 2);
  });

  it('saves text typed while a save is in flight, over the saved revision', async () => {
    render(meetingWith('', 1));
    let answer: (meeting: MeetingDto) => void = () => undefined;
    update.mockImplementationOnce(
      () => new Promise<MeetingDto>(resolve => (answer = resolve))
    );
    act(() => current.onChange('one'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    act(() => current.onChange('one two'));
    update.mockResolvedValueOnce(meetingWith('one two', 3));
    await act(async () => {
      answer(meetingWith('one', 2));
      await vi.runAllTimersAsync();
    });
    expect(update).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenLastCalledWith(meetingId, 'one two', 2);
    expect(current.text).toBe('one two');
    expect(current.issue).toBeNull();
  });

  it('saves a pending draft when the block unmounts', async () => {
    render(meetingWith('', 1));
    update.mockResolvedValueOnce(meetingWith('typed', 2));
    act(() => current.onChange('typed'));
    unmount();
    await settle();
    expect(update).toHaveBeenCalledWith(meetingId, 'typed', 1);
  });

  it('keeps a draft that could not be saved and shows it again on remount', async () => {
    render(meetingWith('', 1));
    update.mockRejectedValueOnce(conflict());
    act(() => current.onChange('kept'));
    unmount();
    await settle();
    render(meetingWith('theirs', 2));
    expect(current.text).toBe('kept');
    expect(current.issue).toBe(MEETING_NOTES_ISSUES.conflict);
  });

  it('keeps text typed during a save that then conflicts, across a remount', async () => {
    render(meetingWith('', 1));
    let fail: (error: unknown) => void = () => undefined;
    update.mockImplementationOnce(
      () => new Promise<MeetingDto>((_resolve, reject) => (fail = reject))
    );
    act(() => current.onChange('first'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    act(() => current.onChange('first and more'));
    unmount();
    await act(async () => {
      fail(conflict());
      await vi.runAllTimersAsync();
    });
    render(meetingWith('theirs', 2));
    expect(current.text).toBe('first and more');
    expect(current.issue).toBe(MEETING_NOTES_ISSUES.conflict);
  });

  it('is saved by the window close flush before the autosave delay', async () => {
    render(meetingWith('', 1));
    update.mockResolvedValueOnce(meetingWith('quick', 2));
    act(() => current.onChange('quick'));
    await act(async () => {
      await pendingEdits.flushAll();
    });
    expect(update).toHaveBeenCalledWith(meetingId, 'quick', 1);
    expect(current.text).toBe('quick');
  });

  it('retries at window close a failed draft whose block went away', async () => {
    render(meetingWith('', 1));
    update.mockRejectedValueOnce(new Error('offline'));
    act(() => current.onChange('kept'));
    unmount();
    await settle();
    expect(meetingNotesDrafts.draft(meetingId)?.issue).toBe(
      MEETING_NOTES_ISSUES.saveFailed
    );
    update.mockResolvedValueOnce(meetingWith('kept', 2));
    await act(async () => {
      await pendingEdits.flushAll();
    });
    expect(update).toHaveBeenLastCalledWith(meetingId, 'kept', 1);
    expect(meetingNotesDrafts.draft(meetingId)).toBeUndefined();
  });
});
