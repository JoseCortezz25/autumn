import { useState } from 'react';
import { Button } from '@/shared/ui/atoms/button';
import { ConfirmDialog } from '@/shared/ui/molecules/confirm-dialog';
import { hasErrorCode } from '@/shared/ipc/app-error';
import { ERROR_CODES } from '@/shared/ipc/contracts';
import { MeetingTabs } from '../molecules/meeting-tabs';
import type { MeetingTabsOption } from '../molecules/meeting-tabs';
import { RecordingPanel } from '../molecules/recording-panel';
import type { MeetingKindPickerOption } from '../molecules/meeting-kind-picker';
import { MeetingTitleField } from '../molecules/meeting-title-field';
import { MeetingNotesField } from '../molecules/meeting-notes-field';
import { TranscriptPanel } from './transcript-panel';
import { TranscriptionSection } from './transcription-section';
import { MeetingClock } from './meeting-clock';
import {
  MEETING_DETAIL_STATES,
  useMeetingDetail
} from '../../hooks/use-meeting-detail';
import { useMeetingRecording } from '../../hooks/use-meeting-recording';
import { useMeetingLevel } from '../../hooks/use-meeting-level';
import { useTranscription } from '../../hooks/use-transcription';
import { useMeetingTitle } from '../../hooks/use-meeting-title';
import {
  MEETING_NOTES_ISSUES,
  useMeetingNotes
} from '../../hooks/use-meeting-notes';
import { deleteMeeting } from '../../api/meeting-client';
import { canStartTranscription } from '../../model/transcription-view';
import type {
  MeetingDetailDto,
  MeetingDto,
  MeetingKind
} from '../../api/meeting.contracts';
import {
  MAX_MEETING_TITLE_CHARS,
  MEETING_KINDS,
  MEETING_STATUSES
} from '../../api/meeting.contracts';
import { toTranscriptLines } from '../../model/transcript-view';
import { userFacingRecordingError } from '../../model/meeting-error';
import { formatElapsedTime } from '../../model/recording-state';
import {
  toTrackRows,
  tracksFor,
  withSystemAudioSilence
} from '../../model/meeting-tracks';
import { meetingMessages, meetingTrackRowLabels } from '../../messages';
import './meeting-block.css';

export const MEETING_BLOCK_TABS = {
  notes: 'notes',
  transcript: 'transcript'
} as const;

export type MeetingBlockTab =
  (typeof MEETING_BLOCK_TABS)[keyof typeof MEETING_BLOCK_TABS];

const KIND_OPTIONS: ReadonlyArray<MeetingKindPickerOption<MeetingKind>> = [
  {
    value: MEETING_KINDS.virtual,
    label: meetingMessages.kinds.virtual.label,
    hint: meetingMessages.kinds.virtual.hint,
    icon: 'videoCall'
  },
  {
    value: MEETING_KINDS.inPerson,
    label: meetingMessages.kinds.inPerson.label,
    hint: meetingMessages.kinds.inPerson.hint,
    icon: 'people'
  }
];

const PANEL_LABELS = {
  panel: meetingMessages.panel.label,
  readyTitle: meetingMessages.panel.readyTitle,
  readyHint: meetingMessages.panel.readyHint,
  kindLegend: meetingMessages.panel.kindLegend,
  start: meetingMessages.controls.record,
  starting: meetingMessages.panel.starting,
  pause: meetingMessages.controls.pause,
  resume: meetingMessages.controls.resume,
  stop: meetingMessages.controls.stop,
  tracks: meetingMessages.panel.tracksLabel,
  unavailableHint: meetingMessages.tracks.unavailableHint,
  silentHint: meetingMessages.tracks.silentHint
} as const;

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

export interface MeetingBlockProps {
  meetingId: string;
}

/**
 * A meeting shown in a note by its marker line (contract §14): its own
 * title, the recording controls, and two tabs, its own notes and the
 * transcript. A marker whose meeting is gone shows a "missing" line. Nothing
 * here edits the host note.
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

  const message =
    meeting.state === MEETING_DETAIL_STATES.loading
      ? meetingMessages.block.loading
      : meeting.state === MEETING_DETAIL_STATES.missing
        ? meetingMessages.block.missing
        : meetingMessages.block.failed;
  return (
    <div
      className="meeting-block meeting-block--status"
      role={meeting.state === MEETING_DETAIL_STATES.loading ? 'status' : 'note'}
    >
      <p className="meeting-block__notice">{message}</p>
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
  const recording = useMeetingRecording(stored.id);
  const title = useMeetingTitle(stored, onMeetingChange);
  const notes = useMeetingNotes(stored, onMeetingChange, onRefresh);
  const [tab, setTab] = useState<MeetingBlockTab>(MEETING_BLOCK_TABS.notes);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  // The kind picked before the start; `null` follows the stored kind.
  const [pickedKind, setPickedKind] = useState<MeetingKind | null>(null);
  const isEnded = stored.status === MEETING_STATUSES.ended;
  const isLive =
    stored.status === MEETING_STATUSES.recording ||
    stored.status === MEETING_STATUSES.paused;
  const levels = useMeetingLevel(
    stored.id,
    stored.status === MEETING_STATUSES.recording
  );
  const transcription = useTranscription(stored.id, isEnded, onRefresh);

  async function runCommand(command: () => Promise<MeetingDto>) {
    try {
      onMeetingChange(await command());
      setErrorMessage(null);
    } catch (error: unknown) {
      setErrorMessage(userFacingRecordingError(error));
      onRefresh();
    }
  }

  function handleDelete() {
    setIsDeleteOpen(false);
    deleteMeeting(stored.id)
      .then(onRefresh)
      .catch((error: unknown) => {
        setErrorMessage(
          hasErrorCode(error, ERROR_CODES.validationFailed)
            ? meetingMessages.block.deleteWhileLive
            : meetingMessages.block.deleteFailed
        );
      });
  }

  const kind = pickedKind ?? stored.kind;
  const trackRows = toTrackRows(
    withSystemAudioSilence(tracksFor(stored, kind), levels.isSystemAudioSilent),
    meetingTrackRowLabels
  );
  const transcriptEmpty = isEnded
    ? transcription.view.kind === 'done'
      ? meetingMessages.transcript.noSpeech
      : ''
    : meetingMessages.transcript.beforeStop;
  const canStart = canStartTranscription(
    transcription.view,
    detail.segments.length > 0,
    isEnded
  );
  const isTranscriptShown = tab === MEETING_BLOCK_TABS.transcript;

  return (
    <section
      className="meeting-block"
      aria-label={meetingMessages.block.label(stored.title)}
    >
      <div className="meeting-block__header">
        <MeetingTitleField
          value={title.value}
          label={meetingMessages.block.title}
          maxLength={MAX_MEETING_TITLE_CHARS}
          onChange={title.onChange}
          onCommit={title.commit}
          onCancel={title.cancel}
        />
        <Button
          variant="ghost"
          size="sm"
          icon="trash"
          aria-label={meetingMessages.block.delete}
          title={
            isLive
              ? meetingMessages.block.deleteWhileLive
              : meetingMessages.block.delete
          }
          disabled={isLive || recording.isPending}
          onClick={() => setIsDeleteOpen(true)}
        />
      </div>
      {title.hasFailed ? (
        <p className="meeting-block__notice" role="alert">
          {meetingMessages.block.renameFailed}
        </p>
      ) : null}
      <RecordingPanel
        status={stored.status}
        statusLabel={
          isEnded
            ? meetingMessages.panel.endedTitle
            : meetingMessages.statusLabels[stored.status]
        }
        timer={
          <MeetingClock meeting={stored} label={meetingMessages.elapsedLabel} />
        }
        kind={kind}
        kindOptions={KIND_OPTIONS}
        tracks={trackRows}
        meterRefs={levels.meters}
        endedSummary={meetingMessages.panel.endedSummary(
          // An ended meeting has no running segment: its time is stored.
          formatElapsedTime(stored.activeMs),
          meetingMessages.kinds[stored.kind].label
        )}
        labels={PANEL_LABELS}
        isPending={recording.isPending}
        onKindChange={setPickedKind}
        // Rust shows the floating controls once the main window loses focus.
        onStart={() => void runCommand(() => recording.start(kind))}
        onTogglePause={() =>
          void runCommand(
            stored.status === MEETING_STATUSES.paused
              ? recording.resume
              : recording.pause
          )
        }
        onStop={() => void runCommand(recording.stop)}
        onToggleMute={source =>
          void runCommand(() => recording.toggleMute(source))
        }
      />
      {errorMessage ? (
        <p className="meeting-block__notice" role="alert">
          {errorMessage}
        </p>
      ) : null}
      <div className="meeting-block__tabs">
        <MeetingTabs<MeetingBlockTab>
          options={TAB_OPTIONS}
          value={tab}
          ariaLabel={meetingMessages.sectionsLabel}
          onChange={setTab}
        />
      </div>
      <div className="meeting-block__panel" hidden={isTranscriptShown}>
        <MeetingNotesField
          value={notes.text}
          label={meetingMessages.block.notesLabel}
          placeholder={meetingMessages.block.notesPlaceholder}
          onChange={notes.onChange}
          onBlur={notes.flush}
        />
        {notes.issue ? (
          <div className="meeting-block__notes-issue" role="alert">
            <p className="meeting-block__notice">
              {NOTES_ISSUE_MESSAGES[notes.issue]}
            </p>
            {notes.issue === MEETING_NOTES_ISSUES.conflict ? (
              <Button variant="secondary" size="sm" onClick={notes.reload}>
                {meetingMessages.block.notesReload}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="meeting-block__panel" hidden={!isTranscriptShown}>
        <TranscriptionSection
          view={transcription.view}
          canStart={canStart}
          actionError={transcription.actionError}
          onStart={transcription.start}
          onCancel={transcription.cancel}
        />
        <TranscriptPanel
          lines={toTranscriptLines(
            detail.segments,
            stored.systemRecordingFile === null
              ? null
              : meetingMessages.transcript.sources
          )}
          label={meetingMessages.transcript.label}
          emptyLabel={transcriptEmpty}
          labels={meetingMessages.transcript}
        />
      </div>
      <ConfirmDialog
        isOpen={isDeleteOpen}
        title={meetingMessages.block.deleteTitle}
        description={meetingMessages.block.deleteDescription}
        confirmLabel={meetingMessages.block.delete}
        isDanger
        onConfirm={handleDelete}
        onCancel={() => setIsDeleteOpen(false)}
      />
    </section>
  );
}
