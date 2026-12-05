// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '@/shared/ipc/app-error';
import type {
  MeetingChangedPayload,
  MeetingDetailDto,
  MeetingDto,
  MeetingSegmentDto
} from '../../api/meeting.contracts';
import * as client from '../../api/meeting-client';
import * as transcriptionClient from '../../api/transcription-client';
import { MeetingBlock } from './meeting-block';

vi.mock('../../api/meeting-client', () => ({
  getMeetingDetail: vi.fn(),
  onMeetingChanged: vi.fn(),
  renameMeeting: vi.fn(),
  updateMeetingNotes: vi.fn(),
  deleteMeeting: vi.fn(),
  getMeetingRecordingLevel: vi.fn(),
  startMeetingRecording: vi.fn(),
  pauseMeetingRecording: vi.fn(),
  resumeMeetingRecording: vi.fn(),
  toggleMeetingMute: vi.fn(),
  stopMeetingRecording: vi.fn()
}));

vi.mock('../../api/transcription-client', () => ({
  getTranscriptionStatus: vi.fn(),
  startTranscription: vi.fn(),
  cancelTranscription: vi.fn()
}));

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const getDetail = vi.mocked(client.getMeetingDetail);

/** Each test uses its own meeting: view state and drafts last the session. */
let meetingId = 'block-0';
let nextMeeting = 0;
let emitChange: (payload: MeetingChangedPayload) => void = () => undefined;
let host: HTMLDivElement;
let root: Root | null = null;

function meeting(overrides: Partial<MeetingDto> = {}): MeetingDto {
  return {
    id: meetingId,
    title: 'Weekly sync',
    status: 'draft',
    kind: 'inPerson',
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
    version: 1,
    ...overrides
  };
}

function ended(overrides: Partial<MeetingDto> = {}): MeetingDto {
  return meeting({
    status: 'ended',
    startedAt: Date.UTC(2026, 11, 4, 14),
    endedAt: Date.UTC(2026, 11, 4, 15),
    activeMs: 42 * 60_000,
    recordingFile: 'a.wav',
    ...overrides
  });
}

const SEGMENT: MeetingSegmentDto = {
  position: 0,
  startMs: 1000,
  endMs: 3000,
  speaker: null,
  source: 'microphone',
  text: 'Hello everyone.'
};

function detailOf(
  stored: MeetingDto,
  segments: MeetingSegmentDto[] = []
): MeetingDetailDto {
  return { meeting: stored, segments };
}

async function flush() {
  await act(async () => {
    for (let round = 0; round < 5; round += 1) {
      await Promise.resolve();
    }
  });
}

async function renderBlock(detail: MeetingDetailDto) {
  getDetail.mockResolvedValue(detail);
  act(() => {
    root = createRoot(host);
    root.render(<MeetingBlock meetingId={meetingId} />);
  });
  await flush();
}

/** Another window changed the meeting: the block reads `next` again. */
async function changeTo(next: MeetingDetailDto) {
  getDetail.mockResolvedValue(next);
  act(() => emitChange({ meetingId }));
  await flush();
}

function query<T extends Element = HTMLElement>(selector: string): T | null {
  return host.querySelector<T>(selector);
}

function panelOf(tabName: string): HTMLElement | null {
  const tab = Array.from(host.querySelectorAll('[role="tab"]')).find(
    element => element.textContent === tabName
  );
  const panelId = tab?.getAttribute('aria-controls');
  return panelId ? document.getElementById(panelId) : null;
}

beforeEach(() => {
  nextMeeting += 1;
  meetingId = `block-${nextMeeting}`;
  vi.clearAllMocks();
  vi.mocked(client.onMeetingChanged).mockImplementation(handler => {
    emitChange = handler;
    return Promise.resolve(() => undefined);
  });
  vi.mocked(client.getMeetingRecordingLevel).mockResolvedValue({
    microphone: 0,
    system: null,
    isSystemAudioSilent: false
  });
  vi.mocked(transcriptionClient.getTranscriptionStatus).mockResolvedValue(null);
  host = document.createElement('div');
  document.body.append(host);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('MeetingBlock tabs', () => {
  it('opens an ended meeting without notes on its transcript', async () => {
    await renderBlock(detailOf(ended(), [SEGMENT]));
    expect(panelOf('Transcript')?.hidden).toBe(false);
    expect(panelOf('Notes')?.hidden).toBe(true);
  });

  it('keeps the notes open when a transcript arrives after the user focused them', async () => {
    await renderBlock(detailOf(ended()));
    const notes = query<HTMLTextAreaElement>('textarea');
    act(() => notes?.focus());
    await changeTo(detailOf(ended(), [SEGMENT]));
    expect(query('[role="tablist"]')).not.toBeNull();
    expect(panelOf('Notes')?.hidden).toBe(false);
    expect(document.activeElement).toBe(notes);
  });

  it('opens a meeting that ends while shown on its notes', async () => {
    await renderBlock(
      detailOf(meeting({ status: 'recording', runningSince: Date.now() }))
    );
    await changeTo(detailOf(ended(), [SEGMENT]));
    expect(panelOf('Notes')?.hidden).toBe(false);
  });
});

function openActions() {
  const trigger = Array.from(
    host.querySelectorAll<HTMLButtonElement>('button')
  ).find(button => button.getAttribute('aria-label') === 'Meeting actions');
  act(() => trigger?.click());
}

function menuItem(label: string): HTMLButtonElement | undefined {
  return Array.from(
    document.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]')
  ).find(item => item.textContent?.includes(label));
}

describe('MeetingBlock actions menu', () => {
  it('says why a live meeting cannot be deleted', async () => {
    await renderBlock(
      detailOf(meeting({ status: 'recording', runningSince: Date.now() }))
    );
    openActions();
    const remove = menuItem('Delete meeting');
    expect(remove?.getAttribute('aria-disabled')).toBe('true');
    const reasonId = remove?.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(reasonId)?.textContent).toBe(
      'Stop the recording before deleting the meeting.'
    );
    act(() => remove?.click());
    expect(
      document.querySelector('[role="alertdialog"], dialog[open]')
    ).toBeNull();
    expect(client.deleteMeeting).not.toHaveBeenCalled();
  });
});

function toggle(): HTMLButtonElement | null {
  return query<HTMLButtonElement>('.meeting-block__toggle');
}

function attention(): HTMLElement | null {
  return query('.meeting-block__row [role="img"]');
}

describe('MeetingBlock collapse', () => {
  it('collapses to its row and opens again, keeping the notes mounted', async () => {
    await renderBlock(detailOf(meeting({ notes: 'Agenda' })));
    const body = document.getElementById(
      toggle()?.getAttribute('aria-controls') ?? ''
    );
    act(() => toggle()?.click());
    expect(toggle()?.getAttribute('aria-expanded')).toBe('false');
    expect(body?.hidden).toBe(true);
    expect(body?.querySelector('textarea')?.value).toBe('Agenda');
    act(() => toggle()?.click());
    expect(toggle()?.getAttribute('aria-expanded')).toBe('true');
    expect(body?.hidden).toBe(false);
  });

  it('marks a collapsed row whose notes could not be saved', async () => {
    vi.mocked(client.updateMeetingNotes).mockRejectedValue({
      code: 'storage_error',
      message: 'disk full',
      retryable: true,
      requestId: 'r1'
    });
    await renderBlock(detailOf(meeting()));
    const notes = query<HTMLTextAreaElement>('textarea');
    act(() => notes?.focus());
    act(() => {
      const setValue = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value'
      )?.set;
      setValue?.call(notes, 'Lost words');
      notes?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => notes?.blur());
    await flush();
    expect(attention()).toBeNull();
    act(() => toggle()?.click());
    expect(attention()?.getAttribute('aria-label')).toBe('Notes not saved');
  });

  it('marks a collapsed row whose transcription failed', async () => {
    vi.mocked(transcriptionClient.getTranscriptionStatus).mockResolvedValue({
      meetingId,
      state: 'failed',
      progress: 0,
      bytesDone: 0,
      bytesTotal: null,
      modelId: null,
      language: null,
      errorCode: null
    });
    await renderBlock(detailOf(ended({ notes: 'Kept' })));
    act(() => toggle()?.click());
    expect(attention()?.getAttribute('aria-label')).toBe(
      'Transcription failed'
    );
  });

  it('shows no marker on a calm collapsed row', async () => {
    await renderBlock(detailOf(ended({ notes: 'Kept' }), [SEGMENT]));
    act(() => toggle()?.click());
    expect(attention()).toBeNull();
  });
});

function buttonNamed(name: string): HTMLButtonElement | undefined {
  return Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(
    button =>
      button.getAttribute('aria-label') === name ||
      button.textContent?.trim() === name
  );
}

describe('MeetingBlock focus across phases', () => {
  it('moves focus from Start to Stop when the recording starts', async () => {
    const live = meeting({ status: 'recording', runningSince: Date.now() });
    vi.mocked(client.startMeetingRecording).mockResolvedValue(live);
    await renderBlock(detailOf(meeting()));
    const start = buttonNamed('Start recording');
    act(() => start?.focus());
    act(() => start?.click());
    await flush();
    expect(document.activeElement).toBe(buttonNamed('Stop'));
  });

  it('moves focus from Stop to the transcription offer when it ends', async () => {
    vi.mocked(client.stopMeetingRecording).mockResolvedValue(ended());
    await renderBlock(
      detailOf(meeting({ status: 'recording', runningSince: Date.now() }))
    );
    const stop = buttonNamed('Stop');
    act(() => stop?.focus());
    act(() => stop?.click());
    await flush();
    expect(document.activeElement).toBe(buttonNamed('Transcribe recording'));
  });

  it('leaves focus alone when the phase changes from elsewhere', async () => {
    await renderBlock(detailOf(meeting()));
    const notes = query<HTMLTextAreaElement>('textarea');
    act(() => notes?.focus());
    await changeTo(
      detailOf(meeting({ status: 'recording', runningSince: Date.now() }))
    );
    expect(document.activeElement).toBe(notes);
  });

  it('surfaces a failed command under the row', async () => {
    vi.mocked(client.startMeetingRecording).mockRejectedValue({
      code: 'internal_error',
      message: 'no microphone',
      retryable: false,
      requestId: 'r2'
    });
    await renderBlock(detailOf(meeting()));
    act(() => buttonNamed('Start recording')?.click());
    await flush();
    expect(query('.meeting-block__notice[role="alert"]')?.textContent).not.toBe(
      ''
    );
  });
});

describe('MeetingBlock rename', () => {
  it('shows the missing row when the renamed meeting is gone', async () => {
    const gone = new AppError({
      code: 'not_found',
      message: 'gone',
      retryable: false,
      requestId: 'r3'
    });
    vi.mocked(client.renameMeeting).mockRejectedValue(gone);
    await renderBlock(detailOf(meeting()));
    getDetail.mockRejectedValue(gone);
    const title = query<HTMLInputElement>('.meeting-block__row input');
    act(() => title?.focus());
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )?.set?.call(title, 'Renamed');
      title?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => title?.blur());
    await flush();
    expect(host.textContent).toContain('Meeting not found');
  });
});

function menuLabels(): Array<{ label: string; isEnabled: boolean }> {
  return Array.from(
    document.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]')
  ).map(item => ({
    label: item.querySelector('.ui-menu__label')?.textContent ?? '',
    isEnabled: !item.disabled && item.getAttribute('aria-disabled') !== 'true'
  }));
}

describe('MeetingBlock menu by phase', () => {
  it('offers only Delete on a draft', async () => {
    await renderBlock(detailOf(meeting()));
    openActions();
    expect(menuLabels()).toEqual([
      { label: 'Delete meeting', isEnabled: true }
    ]);
  });

  it('offers only a disabled Delete while live', async () => {
    await renderBlock(
      detailOf(meeting({ status: 'paused', runningSince: null }))
    );
    openActions();
    expect(menuLabels()).toEqual([
      { label: 'Delete meeting', isEnabled: false }
    ]);
  });

  it('offers Copy transcript and Delete once transcribed', async () => {
    await renderBlock(detailOf(ended(), [SEGMENT]));
    openActions();
    expect(menuLabels()).toEqual([
      { label: 'Copy transcript', isEnabled: true },
      { label: 'Delete meeting', isEnabled: true }
    ]);
  });
});

describe('MeetingBlock command failures', () => {
  const FAILURE = new AppError({
    code: 'internal_error',
    message: 'device lost',
    retryable: false,
    requestId: 'r4'
  });
  const recording = () =>
    detailOf(meeting({ status: 'recording', runningSince: Date.now() }));

  function alerts(): string[] {
    return Array.from(
      host.querySelectorAll('.meeting-block__notice[role="alert"]')
    ).map(alert => alert.textContent ?? '');
  }

  it.each([
    ['Pause', () => vi.mocked(client.pauseMeetingRecording)],
    ['Stop', () => vi.mocked(client.stopMeetingRecording)],
    ['Mute microphone', () => vi.mocked(client.toggleMeetingMute)]
  ])('says why %s failed', async (name, command) => {
    command().mockRejectedValue(FAILURE);
    await renderBlock(recording());
    act(() => buttonNamed(name)?.click());
    await flush();
    expect(command()).toHaveBeenCalled();
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0]).not.toBe('');
  });

  it('says why the delete failed', async () => {
    vi.mocked(client.deleteMeeting).mockRejectedValue(FAILURE);
    await renderBlock(detailOf(meeting()));
    openActions();
    act(() => menuItem('Delete meeting')?.click());
    const confirm = Array.from(
      document.querySelectorAll<HTMLButtonElement>('dialog button')
    ).find(button => button.textContent === 'Delete meeting');
    act(() => confirm?.click());
    await flush();
    expect(client.deleteMeeting).toHaveBeenCalled();
    expect(alerts()).toEqual(['The meeting could not be deleted.']);
  });
});
