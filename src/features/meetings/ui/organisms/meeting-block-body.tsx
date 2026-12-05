import { useId, useState } from 'react';
import { Button } from '@/shared/ui/atoms/button';
import { MeetingNotesField } from '../molecules/meeting-notes-field';
import { MeetingTabs } from '../molecules/meeting-tabs';
import type { MeetingTabsOption } from '../molecules/meeting-tabs';
import { MeetingTranscript } from '../molecules/meeting-transcript';
import { MeetingTranscriptionLine } from '../molecules/meeting-transcription-line';
import {
  MEETING_NOTES_ISSUES,
  useMeetingNotes
} from '../../hooks/use-meeting-notes';
import { useTranscription } from '../../hooks/use-transcription';
import type { MeetingDetailDto, MeetingDto } from '../../api/meeting.contracts';
import {
  MEETING_BLOCK_PHASES,
  MEETING_BLOCK_TABS,
  hasMeetingBlockTabs,
  openingMeetingBlockTab,
  resolveMeetingBlockTab
} from '../../model/meeting-block-view';
import type {
  MeetingBlockPhase,
  MeetingBlockTab
} from '../../model/meeting-block-view';
import { canStartTranscription } from '../../model/transcription-view';
import {
  TRANSCRIPTION_LINE_ACTIONS,
  transcriptCreditOf,
  transcriptionLineOf
} from '../../model/transcription-line';
import type { TranscriptionLineAction } from '../../model/transcription-line';
import { toTranscriptLines } from '../../model/transcript-view';
import { meetingMessages } from '../../messages';

const TAB_OPTIONS: ReadonlyArray<MeetingTabsOption<MeetingBlockTab>> = [
  { value: MEETING_BLOCK_TABS.notes, label: meetingMessages.tabs.notes },
  {
    value: MEETING_BLOCK_TABS.transcript,
    label: meetingMessages.tabs.transcript
  }
];

const NOTES_ISSUE_MESSAGES = {
  [MEETING_NOTES_ISSUES.conflict]: meetingMessages.block.notesConflict,
  [MEETING_NOTES_ISSUES.tooLong]: meetingMessages.block.notesTooLong,
  [MEETING_NOTES_ISSUES.saveFailed]: meetingMessages.block.notesSaveFailed
} as const;

const LINE_ACTION_LABELS: Record<TranscriptionLineAction, string> = {
  [TRANSCRIPTION_LINE_ACTIONS.start]: meetingMessages.transcription.start,
  [TRANSCRIPTION_LINE_ACTIONS.retry]: meetingMessages.transcription.retry,
  [TRANSCRIPTION_LINE_ACTIONS.cancel]: meetingMessages.transcription.cancel
};

export interface MeetingBlockBodyProps {
  detail: MeetingDetailDto;
  phase: MeetingBlockPhase;
  /** The tab picked this session, or `null` (the one with content opens). */
  pickedTab: MeetingBlockTab | null;
  onTabChange: (tab: MeetingBlockTab) => void;
  onMeetingChange: (meeting: MeetingDto) => void;
  onRefresh: () => void;
}

/**
 * Under the row: the transcription's line once the meeting ended, then the
 * meeting's own notes (writable from the draft on, so the user can
 * prepare). Once a transcript exists, Notes | Transcript tabs switch
 * between the notes and the transcript.
 */
export function MeetingBlockBody({
  detail,
  phase,
  pickedTab,
  onTabChange,
  onMeetingChange,
  onRefresh
}: MeetingBlockBodyProps) {
  const stored = detail.meeting;
  const isEnded = phase === MEETING_BLOCK_PHASES.ended;
  const notes = useMeetingNotes(stored, onMeetingChange, onRefresh);
  const transcription = useTranscription(stored.id, isEnded, onRefresh);
  const baseId = useId();
  // Chosen once, at mount; the notes keep the panel once the user works in
  // them (see `resolveMeetingBlockTab`).
  const [openingTab] = useState(() =>
    openingMeetingBlockTab(isEnded, notes.text)
  );
  const [hasUsedNotes, setHasUsedNotes] = useState(false);
  const hasTranscript = detail.segments.length > 0;
  const hasTabs = hasMeetingBlockTabs(phase, hasTranscript);
  const tab = resolveMeetingBlockTab({
    picked: pickedTab,
    hasTabs,
    openingTab,
    hasUsedNotes
  });
  const line = isEnded
    ? transcriptionLineOf(
        transcription.view,
        canStartTranscription(transcription.view, hasTranscript, isEnded),
        hasTranscript
      )
    : null;
  const tabIdOf = (value: MeetingBlockTab) => `${baseId}-tab-${value}`;
  const panelIdOf = (value: MeetingBlockTab) => `${baseId}-panel-${value}`;
  const notesStatusId = `${baseId}-notes-status`;

  function handleLineAction() {
    if (line?.action === TRANSCRIPTION_LINE_ACTIONS.cancel) {
      transcription.cancel();
    } else {
      transcription.start();
    }
  }

  const isConflict = notes.issue === MEETING_NOTES_ISSUES.conflict;
  const notesStatus =
    notes.issue !== null
      ? NOTES_ISSUE_MESSAGES[notes.issue]
      : notes.isSaving
        ? meetingMessages.block.notesSaving
        : '';

  return (
    <>
      {line === null ? null : (
        <MeetingTranscriptionLine
          tone={line.tone}
          label={line.label}
          detail={line.detail}
          percent={line.percent}
          progressLabel={meetingMessages.transcription.progress}
          actionLabel={
            line.action === null ? null : LINE_ACTION_LABELS[line.action]
          }
          onAction={handleLineAction}
        />
      )}
      {transcription.actionError ? (
        <p className="meeting-block__notice" role="alert">
          {transcription.actionError}
        </p>
      ) : null}
      {hasTabs ? (
        <MeetingTabs<MeetingBlockTab>
          options={TAB_OPTIONS}
          value={tab}
          ariaLabel={meetingMessages.sectionsLabel}
          tabIdOf={tabIdOf}
          panelIdOf={panelIdOf}
          onChange={onTabChange}
        />
      ) : null}
      <div
        id={panelIdOf(MEETING_BLOCK_TABS.notes)}
        className="meeting-block__panel"
        role={hasTabs ? 'tabpanel' : undefined}
        aria-labelledby={
          hasTabs ? tabIdOf(MEETING_BLOCK_TABS.notes) : undefined
        }
        hidden={tab !== MEETING_BLOCK_TABS.notes}
      >
        <MeetingNotesField
          value={notes.text}
          label={meetingMessages.block.notesLabel}
          placeholder={meetingMessages.block.notesPlaceholder}
          describedBy={notesStatusId}
          onFocus={() => setHasUsedNotes(true)}
          onChange={text => {
            setHasUsedNotes(true);
            notes.onChange(text);
          }}
          onBlur={notes.flush}
        />
        {/* A conflict needs a decision; anything else is a quiet word. */}
        <div
          id={notesStatusId}
          className={
            isConflict
              ? 'meeting-block__notes-status meeting-block__notes-status--conflict'
              : notes.issue !== null
                ? 'meeting-block__notes-status meeting-block__notes-status--issue'
                : 'meeting-block__notes-status'
          }
          role={notes.issue !== null ? 'alert' : 'status'}
        >
          {notesStatus}
          {isConflict ? (
            <Button variant="secondary" size="sm" onClick={notes.reload}>
              {meetingMessages.block.notesReload}
            </Button>
          ) : null}
        </div>
      </div>
      {hasTabs ? (
        <div
          id={panelIdOf(MEETING_BLOCK_TABS.transcript)}
          className="meeting-block__panel"
          role="tabpanel"
          aria-labelledby={tabIdOf(MEETING_BLOCK_TABS.transcript)}
          hidden={tab !== MEETING_BLOCK_TABS.transcript}
        >
          <MeetingTranscript
            lines={toTranscriptLines(
              detail.segments,
              stored.systemRecordingFile === null
                ? null
                : meetingMessages.transcript.sources
            )}
            label={meetingMessages.transcript.label}
            credit={transcriptCreditOf(transcription.view)}
          />
        </div>
      ) : null}
    </>
  );
}
