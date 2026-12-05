// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '@/shared/ipc/app-error';
import { ERROR_CODES } from '@/shared/ipc/contracts';
import type {
  MeetingChangedPayload,
  MeetingDetailDto,
  MeetingDto
} from '../api/meeting.contracts';
import * as client from '../api/meeting-client';
import { MEETING_DETAIL_STATES, useMeetingDetail } from './use-meeting-detail';
import type { MeetingDetail } from './use-meeting-detail';
import { meetingNotesDrafts } from './use-meeting-notes';

vi.mock('../api/meeting-client', () => ({
  getMeetingDetail: vi.fn(),
  onMeetingChanged: vi.fn(),
  updateMeetingNotes: vi.fn()
}));

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const getDetail = vi.mocked(client.getMeetingDetail);
const onChanged = vi.mocked(client.onMeetingChanged);
const updateNotes = vi.mocked(client.updateMeetingNotes);

function detailOf(id: string, title: string): MeetingDetailDto {
  const meeting: MeetingDto = {
    id,
    title,
    status: 'draft',
    kind: 'virtual',
    startedAt: null,
    endedAt: null,
    noteId: 'note-1',
    notes: '',
    notesVersion: 1,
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
  return { meeting, segments: [] };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>(done => (resolve = done));
  return { promise, resolve };
}

let host: HTMLDivElement;
let root: Root | null = null;
let current: MeetingDetail;
let announce: (payload: MeetingChangedPayload) => void = () => undefined;

function Probe({ meetingId }: { meetingId: string }) {
  current = useMeetingDetail(meetingId);
  return null;
}

function render(meetingId: string) {
  act(() => {
    root ??= createRoot(host);
    root.render(<Probe meetingId={meetingId} />);
  });
}

beforeEach(() => {
  getDetail.mockReset();
  onChanged.mockReset();
  onChanged.mockImplementation(handler => {
    announce = handler;
    return Promise.resolve(() => undefined);
  });
  host = document.createElement('div');
  document.body.append(host);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host.remove();
});

describe('useMeetingDetail', () => {
  it('drops the answer for a meeting it no longer shows', async () => {
    const first = deferred<MeetingDetailDto>();
    const second = deferred<MeetingDetailDto>();
    getDetail
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    render('a');
    render('b');
    await act(async () => {
      second.resolve(detailOf('b', 'Second'));
      await second.promise;
    });
    await act(async () => {
      first.resolve(detailOf('a', 'First'));
      await first.promise;
    });
    expect(current.state).toBe(MEETING_DETAIL_STATES.ready);
    expect(current.detail?.meeting.id).toBe('b');
  });

  it('shows a missing meeting for not_found', async () => {
    getDetail.mockRejectedValueOnce(
      new AppError({
        code: ERROR_CODES.notFound,
        message: 'gone',
        retryable: false,
        requestId: ''
      })
    );
    render('gone');
    await act(async () => {
      await Promise.resolve();
    });
    expect(current.state).toBe(MEETING_DETAIL_STATES.missing);
    expect(current.detail).toBeNull();
  });

  it('re-reads on a change of its own meeting only', async () => {
    getDetail.mockResolvedValue(detailOf('a', 'First'));
    render('a');
    await act(async () => {
      await Promise.resolve();
    });
    expect(getDetail).toHaveBeenCalledTimes(1);
    await act(async () => {
      announce({ meetingId: 'other' });
      await Promise.resolve();
    });
    expect(getDetail).toHaveBeenCalledTimes(1);
    getDetail.mockResolvedValueOnce(detailOf('a', 'Renamed'));
    await act(async () => {
      announce({ meetingId: 'a' });
      await Promise.resolve();
    });
    expect(current.detail?.meeting.title).toBe('Renamed');
  });

  it('keeps a meeting a command returned over a re-read sent before it', async () => {
    getDetail.mockResolvedValueOnce(detailOf('a', 'First'));
    render('a');
    await act(async () => {
      await Promise.resolve();
    });
    const late = deferred<MeetingDetailDto>();
    getDetail.mockReturnValueOnce(late.promise);
    await act(async () => {
      announce({ meetingId: 'a' });
      await Promise.resolve();
    });
    act(() => current.applyMeeting(detailOf('a', 'Saved').meeting));
    await act(async () => {
      late.resolve(detailOf('a', 'Older'));
      await late.promise;
    });
    expect(current.detail?.meeting.title).toBe('Saved');
  });

  it('reads the notes a save in flight stores when it mounts meanwhile', async () => {
    // The stored meeting, as each read finds it.
    let stored = detailOf('mounting', 'Sync');
    getDetail.mockImplementation(() => Promise.resolve(stored));
    const save = deferred<MeetingDto>();
    updateNotes.mockReturnValueOnce(save.promise);
    // Another block of the same meeting saves its notes...
    meetingNotesDrafts.edit('mounting', 'Typed elsewhere', 1);
    const flushed = meetingNotesDrafts.flush('mounting');
    // ...while this block mounts (before the change event could reach it).
    render('mounting');
    await act(async () => {
      const saved: MeetingDto = {
        ...stored.meeting,
        notes: 'Typed elsewhere',
        notesVersion: 2
      };
      stored = { ...stored, meeting: saved };
      save.resolve(saved);
      await flushed;
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(current.state).toBe(MEETING_DETAIL_STATES.ready);
    expect(current.detail?.meeting.notesVersion).toBe(2);
    expect(current.detail?.meeting.notes).toBe('Typed elsewhere');
  });
});
