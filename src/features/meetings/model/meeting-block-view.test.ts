import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MEETING_BLOCK_VIEW,
  MEETING_BLOCK_ATTENTIONS,
  MEETING_BLOCK_PHASES,
  MEETING_BLOCK_TABS,
  hasMeetingBlockTabs,
  meetingBlockAttentionOf,
  meetingBlockPhaseOf,
  meetingBlockViewOf,
  openingMeetingBlockTab,
  rememberMeetingBlockView,
  resolveMeetingBlockTab
} from './meeting-block-view';

describe('meeting block view', () => {
  it('starts expanded, with no tab picked, following the stored kind', () => {
    expect(meetingBlockViewOf('unseen')).toEqual(DEFAULT_MEETING_BLOCK_VIEW);
    expect(DEFAULT_MEETING_BLOCK_VIEW).toEqual({
      tab: null,
      isCollapsed: false,
      pickedKind: null
    });
  });

  it('remembers the tab, the collapsed state and the picked kind per meeting', () => {
    rememberMeetingBlockView('a', {
      tab: MEETING_BLOCK_TABS.transcript,
      isCollapsed: true,
      pickedKind: 'inPerson'
    });
    expect(meetingBlockViewOf('a')).toEqual({
      tab: MEETING_BLOCK_TABS.transcript,
      isCollapsed: true,
      pickedKind: 'inPerson'
    });
    expect(meetingBlockViewOf('b')).toEqual(DEFAULT_MEETING_BLOCK_VIEW);
  });
});

describe('meetingBlockPhaseOf', () => {
  it('maps each status to the row it shows', () => {
    expect(meetingBlockPhaseOf('draft')).toBe(MEETING_BLOCK_PHASES.draft);
    expect(meetingBlockPhaseOf('recording')).toBe(MEETING_BLOCK_PHASES.live);
    expect(meetingBlockPhaseOf('paused')).toBe(MEETING_BLOCK_PHASES.live);
    expect(meetingBlockPhaseOf('ended')).toBe(MEETING_BLOCK_PHASES.ended);
  });
});

describe('hasMeetingBlockTabs', () => {
  it('shows tabs only for an ended meeting with a transcript', () => {
    expect(hasMeetingBlockTabs(MEETING_BLOCK_PHASES.ended, true)).toBe(true);
    expect(hasMeetingBlockTabs(MEETING_BLOCK_PHASES.ended, false)).toBe(false);
    expect(hasMeetingBlockTabs(MEETING_BLOCK_PHASES.live, true)).toBe(false);
    expect(hasMeetingBlockTabs(MEETING_BLOCK_PHASES.draft, false)).toBe(false);
  });
});

describe('openingMeetingBlockTab', () => {
  it('opens an ended meeting on the notes the user wrote, else the transcript', () => {
    expect(openingMeetingBlockTab(true, 'Agenda')).toBe(
      MEETING_BLOCK_TABS.notes
    );
    expect(openingMeetingBlockTab(true, '  \n')).toBe(
      MEETING_BLOCK_TABS.transcript
    );
  });

  it('opens a meeting not ended yet on the notes', () => {
    expect(openingMeetingBlockTab(false, '')).toBe(MEETING_BLOCK_TABS.notes);
  });
});

describe('resolveMeetingBlockTab', () => {
  const base = {
    picked: null,
    hasTabs: true,
    openingTab: MEETING_BLOCK_TABS.transcript,
    hasUsedNotes: false
  };

  it('is always the notes without tabs, even if the transcript was picked', () => {
    expect(
      resolveMeetingBlockTab({
        ...base,
        picked: MEETING_BLOCK_TABS.transcript,
        hasTabs: false
      })
    ).toBe(MEETING_BLOCK_TABS.notes);
  });

  it('keeps the tab picked this session', () => {
    expect(
      resolveMeetingBlockTab({ ...base, picked: MEETING_BLOCK_TABS.notes })
    ).toBe(MEETING_BLOCK_TABS.notes);
    expect(
      resolveMeetingBlockTab({
        ...base,
        picked: MEETING_BLOCK_TABS.transcript,
        hasUsedNotes: true
      })
    ).toBe(MEETING_BLOCK_TABS.transcript);
  });

  it('opens on the tab chosen at mount while nothing was picked or used', () => {
    expect(resolveMeetingBlockTab(base)).toBe(MEETING_BLOCK_TABS.transcript);
  });

  it('stays on the notes once the user worked in them, when tabs appear later', () => {
    expect(resolveMeetingBlockTab({ ...base, hasUsedNotes: true })).toBe(
      MEETING_BLOCK_TABS.notes
    );
  });
});

describe('meetingBlockAttentionOf', () => {
  const CALM = {
    hasNotesIssue: false,
    isTranscriptionFailed: false,
    hasTranscriptionError: false
  };

  it('is null while nothing needs the user', () => {
    expect(meetingBlockAttentionOf(CALM)).toBeNull();
  });

  it('points at the notes first: unsaved text matters most', () => {
    expect(
      meetingBlockAttentionOf({
        hasNotesIssue: true,
        isTranscriptionFailed: true,
        hasTranscriptionError: true
      })
    ).toBe(MEETING_BLOCK_ATTENTIONS.notes);
  });

  it('points at the transcription when it failed or a command on it did', () => {
    expect(
      meetingBlockAttentionOf({ ...CALM, isTranscriptionFailed: true })
    ).toBe(MEETING_BLOCK_ATTENTIONS.transcription);
    expect(
      meetingBlockAttentionOf({ ...CALM, hasTranscriptionError: true })
    ).toBe(MEETING_BLOCK_ATTENTIONS.transcription);
  });
});
