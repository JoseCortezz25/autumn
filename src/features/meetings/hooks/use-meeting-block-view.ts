import { useState } from 'react';
import type { MeetingKind } from '../api/meeting.contracts';
import {
  meetingBlockViewOf,
  rememberMeetingBlockView
} from '../model/meeting-block-view';
import type {
  MeetingBlockTab,
  MeetingBlockView
} from '../model/meeting-block-view';

export interface MeetingBlockViewState extends MeetingBlockView {
  setTab: (tab: MeetingBlockTab) => void;
  setPickedKind: (kind: MeetingKind) => void;
  toggleCollapsed: () => void;
}

/**
 * The block's tab, collapsed state and picked kind, restored when the block
 * mounts again.
 */
export function useMeetingBlockView(meetingId: string): MeetingBlockViewState {
  const [view, setView] = useState(() => meetingBlockViewOf(meetingId));

  function update(next: MeetingBlockView): void {
    rememberMeetingBlockView(meetingId, next);
    setView(next);
  }

  return {
    ...view,
    setTab: tab => update({ ...view, tab }),
    setPickedKind: pickedKind => update({ ...view, pickedKind }),
    toggleCollapsed: () => update({ ...view, isCollapsed: !view.isCollapsed })
  };
}
