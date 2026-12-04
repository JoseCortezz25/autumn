// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pendingEdits } from '@/shared/editing/pending-edits';
import type { MeetingDto } from '../api/meeting.contracts';
import * as client from '../api/meeting-client';
import { useMeetingTitle } from './use-meeting-title';
import type { MeetingTitle } from './use-meeting-title';

vi.mock('../api/meeting-client', () => ({
  renameMeeting: vi.fn()
}));

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const rename = vi.mocked(client.renameMeeting);

function meetingTitled(title: string): MeetingDto {
  return {
    id: 'meeting-1',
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
}

let host: HTMLDivElement;
let root: Root | null = null;
let current: MeetingTitle;
const onSaved = vi.fn();

function Probe({ meeting }: { meeting: MeetingDto }) {
  current = useMeetingTitle(meeting, onSaved);
  return null;
}

function render(meeting: MeetingDto) {
  act(() => {
    root ??= createRoot(host);
    root.render(<Probe meeting={meeting} />);
  });
}

beforeEach(() => {
  rename.mockReset();
  onSaved.mockReset();
  host = document.createElement('div');
  document.body.append(host);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host.remove();
});

describe('useMeetingTitle', () => {
  it('renames on commit with the trimmed title', async () => {
    const saved = meetingTitled('Planning');
    rename.mockResolvedValueOnce(saved);
    render(meetingTitled('Meeting'));
    act(() => current.onChange('  Planning '));
    expect(current.value).toBe('  Planning ');
    await act(async () => current.commit());
    expect(rename).toHaveBeenCalledExactlyOnceWith('meeting-1', 'Planning');
    expect(onSaved).toHaveBeenCalledWith(saved);
  });

  it('goes back to the stored title for a blank or unchanged one', async () => {
    render(meetingTitled('Meeting'));
    act(() => current.onChange('   '));
    await act(async () => current.commit());
    act(() => current.onChange('Meeting'));
    await act(async () => current.commit());
    expect(rename).not.toHaveBeenCalled();
    expect(current.value).toBe('Meeting');
  });

  it('keeps the typed title when the rename fails', async () => {
    rename.mockRejectedValueOnce(new Error('storage'));
    render(meetingTitled('Meeting'));
    act(() => current.onChange('Planning'));
    await act(async () => current.commit());
    expect(current.hasFailed).toBe(true);
    expect(current.value).toBe('Planning');
  });

  it('commits a typed title when the window closes', async () => {
    rename.mockResolvedValueOnce(meetingTitled('Planning'));
    render(meetingTitled('Meeting'));
    act(() => current.onChange('Planning'));
    await act(async () => {
      await pendingEdits.flushAll();
    });
    expect(rename).toHaveBeenCalledExactlyOnceWith('meeting-1', 'Planning');
  });

  it('commits a typed title when the block unmounts', async () => {
    rename.mockResolvedValueOnce(meetingTitled('Planning'));
    render(meetingTitled('Meeting'));
    act(() => current.onChange('Planning'));
    act(() => root?.unmount());
    root = null;
    await act(async () => {
      await pendingEdits.flushAll();
    });
    expect(rename).toHaveBeenCalledExactlyOnceWith('meeting-1', 'Planning');
  });
});
