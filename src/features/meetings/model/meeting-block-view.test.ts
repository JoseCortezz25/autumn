import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MEETING_BLOCK_VIEW,
  MEETING_BLOCK_TABS,
  meetingBlockViewOf,
  rememberMeetingBlockView
} from './meeting-block-view';

describe('meeting block view', () => {
  it('starts on the notes tab following the stored kind', () => {
    expect(meetingBlockViewOf('unseen')).toEqual(DEFAULT_MEETING_BLOCK_VIEW);
  });

  it('remembers the tab and the picked kind per meeting', () => {
    rememberMeetingBlockView('a', {
      tab: MEETING_BLOCK_TABS.transcript,
      pickedKind: 'inPerson'
    });
    expect(meetingBlockViewOf('a')).toEqual({
      tab: MEETING_BLOCK_TABS.transcript,
      pickedKind: 'inPerson'
    });
    expect(meetingBlockViewOf('b')).toEqual(DEFAULT_MEETING_BLOCK_VIEW);
  });
});
