import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MEETING_BLOCK_VIEW,
  MEETING_BLOCK_PHASES,
  MEETING_BLOCK_TABS,
  hasMeetingBlockTabs,
  meetingBlockPhaseOf,
  meetingBlockViewOf,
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

describe('resolveMeetingBlockTab', () => {
  it('is always the notes without tabs, even if the transcript was picked', () => {
    expect(
      resolveMeetingBlockTab(MEETING_BLOCK_TABS.transcript, false, '')
    ).toBe(MEETING_BLOCK_TABS.notes);
  });

  it('keeps the tab picked this session', () => {
    expect(resolveMeetingBlockTab(MEETING_BLOCK_TABS.notes, true, '')).toBe(
      MEETING_BLOCK_TABS.notes
    );
    expect(
      resolveMeetingBlockTab(MEETING_BLOCK_TABS.transcript, true, 'Agenda')
    ).toBe(MEETING_BLOCK_TABS.transcript);
  });

  it('opens on the tab that has content when none was picked', () => {
    expect(resolveMeetingBlockTab(null, true, '  \n')).toBe(
      MEETING_BLOCK_TABS.transcript
    );
    expect(resolveMeetingBlockTab(null, true, 'Agenda')).toBe(
      MEETING_BLOCK_TABS.notes
    );
  });
});
