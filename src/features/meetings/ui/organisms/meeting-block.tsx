import { useId } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import {
  MEETING_DETAIL_STATES,
  useMeetingDetail
} from '../../hooks/use-meeting-detail';
import type { MeetingDetailState } from '../../hooks/use-meeting-detail';
import { useMeetingBlockView } from '../../hooks/use-meeting-block-view';
import { useMeetingNotes } from '../../hooks/use-meeting-notes';
import { useTranscription } from '../../hooks/use-transcription';
import {
  MEETING_BLOCK_PHASES,
  meetingBlockAttentionOf,
  meetingBlockPhaseOf
} from '../../model/meeting-block-view';
import type { MeetingDetailDto, MeetingDto } from '../../api/meeting.contracts';
import { meetingMessages } from '../../messages';
import { MeetingBlockHeader } from './meeting-block-header';
import { MeetingBlockBody } from './meeting-block-body';
import './meeting-block.css';

export interface MeetingBlockProps {
  meetingId: string;
}

/**
 * A meeting shown in a note by its marker line (contract §14): one calm
 * block whose row follows the recording (draft, live, ended) and whose body
 * holds the meeting's own notes and, once transcribed, its transcript. The
 * block collapses to its row. A marker whose meeting is gone shows one
 * muted row. Nothing here edits the host note.
 */
export function MeetingBlock({ meetingId }: MeetingBlockProps) {
  const meeting = useMeetingDetail(meetingId);

  if (meeting.state === MEETING_DETAIL_STATES.ready && meeting.detail) {
    return (
      <LoadedMeetingBlock
        detail={meeting.detail}
        onMeetingChange={meeting.applyMeeting}
        onRefresh={() => void meeting.refresh()}
      />
    );
  }
  return <MeetingBlockStatus state={meeting.state} />;
}

/** Loading, missing or failed: the block's row, muted, with one sentence. */
function MeetingBlockStatus({ state }: { state: MeetingDetailState }) {
  const isLoading = state === MEETING_DETAIL_STATES.loading;
  const isMissing = state === MEETING_DETAIL_STATES.missing;
  const message = isLoading
    ? meetingMessages.block.loading
    : isMissing
      ? meetingMessages.block.missing
      : meetingMessages.block.failed;
  return (
    <div
      className={`meeting-block meeting-block--status meeting-block--${state}`}
      role={isLoading ? 'status' : 'note'}
    >
      <div className="meeting-block__row">
        <span className="meeting-block__glyph" aria-hidden="true">
          <Icon name="mic" size={16} />
        </span>
        <p className="meeting-block__status-text">
          <span>{message}</span>
          {isMissing ? (
            <span className="meeting-block__status-hint">
              {meetingMessages.block.missingHint}
            </span>
          ) : null}
        </p>
      </div>
    </div>
  );
}

interface LoadedMeetingBlockProps {
  detail: MeetingDetailDto;
  onMeetingChange: (meeting: MeetingDto) => void;
  onRefresh: () => void;
}

function LoadedMeetingBlock({
  detail,
  onMeetingChange,
  onRefresh
}: LoadedMeetingBlockProps) {
  const stored = detail.meeting;
  const view = useMeetingBlockView(stored.id);
  const bodyId = useId();
  const phase = meetingBlockPhaseOf(stored.status);
  // Read here, not in the body: the row marks their issues while collapsed.
  const notes = useMeetingNotes(stored, onMeetingChange, onRefresh);
  const transcription = useTranscription(
    stored.id,
    phase === MEETING_BLOCK_PHASES.ended,
    onRefresh
  );
  const attention = meetingBlockAttentionOf({
    hasNotesIssue: notes.issue !== null,
    isTranscriptionFailed: transcription.view.kind === 'failed',
    hasTranscriptionError: transcription.actionError !== null
  });

  return (
    <section
      className={`meeting-block meeting-block--${stored.status}`}
      aria-label={meetingMessages.block.label(stored.title)}
    >
      <MeetingBlockHeader
        detail={detail}
        phase={phase}
        kind={view.pickedKind ?? stored.kind}
        isCollapsed={view.isCollapsed}
        attention={view.isCollapsed ? attention : null}
        bodyId={bodyId}
        onKindChange={view.setPickedKind}
        onToggleCollapsed={view.toggleCollapsed}
        onMeetingChange={onMeetingChange}
        onRefresh={onRefresh}
      />
      {/* Hidden, not unmounted, while collapsed: unsaved notes stay put. */}
      <div
        id={bodyId}
        className="meeting-block__body"
        hidden={view.isCollapsed}
      >
        <MeetingBlockBody
          detail={detail}
          phase={phase}
          pickedTab={view.tab}
          onTabChange={view.setTab}
          notes={notes}
          transcription={transcription}
        />
      </div>
    </section>
  );
}
