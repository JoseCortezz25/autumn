import { useState } from 'react';
import type { ReactNode } from 'react';
import { MeetingTabs } from '../molecules/meeting-tabs';
import type { MeetingTabsOption } from '../molecules/meeting-tabs';
import { RecordingControls } from '../molecules/recording-controls';
import { TranscriptPanel } from './transcript-panel';
import { TranscriptionSection } from './transcription-section';
import { useMeetingForNote } from '../../hooks/use-meeting-for-note';
import { useMeetingRecording } from '../../hooks/use-meeting-recording';
import { useTranscription } from '../../hooks/use-transcription';
import { canStartTranscription } from '../../model/transcription-view';
import { showMeetingPopup } from '../../api/meeting-client';
import type { MeetingDto } from '../../api/meeting.contracts';
import { MEETING_STATUSES } from '../../api/meeting.contracts';
import { toTranscriptLines } from '../../model/transcript-view';
import { userFacingRecordingError } from '../../model/meeting-error';
import {
  formatElapsedTime,
  meetingElapsedMilliseconds,
  recordingControlsFor
} from '../../model/recording-state';
import { meetingMessages } from '../../messages';
import './meeting-note-view.css';

export const MEETING_TABS = {
  notes: 'notes',
  transcript: 'transcript'
} as const;

export type MeetingTab = (typeof MEETING_TABS)[keyof typeof MEETING_TABS];

const TAB_OPTIONS: ReadonlyArray<MeetingTabsOption<MeetingTab>> = [
  {
    value: MEETING_TABS.notes,
    label: meetingMessages.tabs.notes
  },
  {
    value: MEETING_TABS.transcript,
    label: meetingMessages.tabs.transcript
  }
];

/** What the meeting adds around the shared note page; the page itself stays mounted. */
export interface MeetingWorkspaceSlots {
  /** Recording controls (and their notices) under the page title. */
  headerExtra: ReactNode;
  /** Notes / Transcript tabs, placed between the header and the note body. */
  tabs: ReactNode;
  /** True while the Transcript tab shows: the note body is hidden, not unmounted. */
  isBodyHidden: boolean;
  /** The transcript panel, kept mounted below the note body. */
  children: ReactNode;
}

export interface MeetingNoteViewProps {
  noteId: string;
  /** Renders the note workspace (shared header and editor) with this meeting's slots. */
  renderWorkspace: (slots: MeetingWorkspaceSlots) => ReactNode;
}

/** A meeting note: recording controls and two tabs around the shared note page. */
export function MeetingNoteView({
  noteId,
  renderWorkspace
}: MeetingNoteViewProps) {
  const meeting = useMeetingForNote(noteId);
  const detail = meeting.detail;
  const stored = detail?.meeting ?? null;
  const recording = useMeetingRecording(
    stored?.id ?? '',
    stored !== null && stored.runningSince !== null
  );
  const [tab, setTab] = useState<MeetingTab>(MEETING_TABS.notes);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isEnded = stored !== null && stored.status === MEETING_STATUSES.ended;
  const transcription = useTranscription(
    stored?.id ?? '',
    isEnded,
    () => void meeting.refresh().catch(() => undefined)
  );

  async function runCommand(command: () => Promise<MeetingDto>) {
    try {
      const updated = await command();
      meeting.applyMeeting(updated);
      setErrorMessage(null);
    } catch (error: unknown) {
      setErrorMessage(userFacingRecordingError(error));
      void meeting.refresh().catch(() => undefined);
    }
  }

  if (!detail || !stored) {
    return (
      <>
        {renderWorkspace({
          headerExtra: (
            <p className="meeting-note-view__notice" role="status">
              {meeting.isLoading
                ? meetingMessages.detail.loading
                : meetingMessages.detail.unavailable}
            </p>
          ),
          tabs: null,
          isBodyHidden: false,
          children: null
        })}
      </>
    );
  }

  const controls = recordingControlsFor(stored.status, stored.isMuted);
  const elapsed = formatElapsedTime(
    meetingElapsedMilliseconds(stored, recording.now)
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
  const isTranscriptShown = tab === MEETING_TABS.transcript;

  return (
    <>
      {renderWorkspace({
        headerExtra: (
          <>
            <RecordingControls
              statusLabel={meetingMessages.statusLabels[stored.status]}
              elapsed={elapsed}
              elapsedLabel={meetingMessages.elapsedLabel}
              controls={controls}
              labels={meetingMessages.controls}
              isPending={recording.isPending}
              onRecord={() =>
                void runCommand(async () => {
                  const started = await recording.start();
                  // The floating controls appear with the recording; a failure to show them is not fatal.
                  void showMeetingPopup(started.id).catch(() => undefined);
                  return started;
                })
              }
              onPauseToggle={() =>
                void runCommand(
                  controls.pause.action === 'resume'
                    ? recording.resume
                    : recording.pause
                )
              }
              onStop={() => void runCommand(recording.stop)}
              onMuteToggle={() => void runCommand(recording.toggleMute)}
              canOpenPopup={
                stored.status === MEETING_STATUSES.recording ||
                stored.status === MEETING_STATUSES.paused
              }
              onOpenPopup={() =>
                void showMeetingPopup(stored.id).catch(() =>
                  setErrorMessage(meetingMessages.popup.openFailed)
                )
              }
            />
            {errorMessage ? (
              <p className="meeting-note-view__notice" role="alert">
                {errorMessage}
              </p>
            ) : null}
          </>
        ),
        tabs: (
          <div className="meeting-note-view__tabs">
            <MeetingTabs<MeetingTab>
              options={TAB_OPTIONS}
              value={tab}
              ariaLabel={meetingMessages.sectionsLabel}
              onChange={setTab}
            />
          </div>
        ),
        isBodyHidden: isTranscriptShown,
        children: (
          <div
            className="meeting-note-view__transcript"
            hidden={!isTranscriptShown}
          >
            <TranscriptionSection
              view={transcription.view}
              canStart={canStart}
              actionError={transcription.actionError}
              onStart={transcription.start}
              onCancel={transcription.cancel}
            />
            <TranscriptPanel
              lines={toTranscriptLines(detail.segments)}
              label={meetingMessages.transcript.label}
              emptyLabel={transcriptEmpty}
            />
          </div>
        )
      })}
    </>
  );
}
