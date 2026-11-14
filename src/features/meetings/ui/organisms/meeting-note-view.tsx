import { useState } from 'react';
import type { ReactNode } from 'react';
import { MeetingTabs } from '../molecules/meeting-tabs';
import type { MeetingTabsOption } from '../molecules/meeting-tabs';
import { RecordingPanel } from '../molecules/recording-panel';
import type { MeetingKindPickerOption } from '../molecules/meeting-kind-picker';
import { TranscriptPanel } from './transcript-panel';
import { TranscriptionSection } from './transcription-section';
import { useMeetingForNote } from '../../hooks/use-meeting-for-note';
import { useMeetingRecording } from '../../hooks/use-meeting-recording';
import { useMeetingLevel } from '../../hooks/use-meeting-level';
import { useTranscription } from '../../hooks/use-transcription';
import { canStartTranscription } from '../../model/transcription-view';
import { showMeetingPopup } from '../../api/meeting-client';
import type { MeetingDto, MeetingKind } from '../../api/meeting.contracts';
import { MEETING_KINDS, MEETING_STATUSES } from '../../api/meeting.contracts';
import { toTranscriptLines } from '../../model/transcript-view';
import { userFacingRecordingError } from '../../model/meeting-error';
import {
  formatElapsedTime,
  meetingElapsedMilliseconds
} from '../../model/recording-state';
import {
  toTrackRows,
  tracksFor,
  withSystemAudioSilence
} from '../../model/meeting-tracks';
import { voiceMeterBars } from '../../model/voice-meter';
import { meetingMessages, meetingTrackRowLabels } from '../../messages';
import './meeting-note-view.css';

export const MEETING_TABS = {
  notes: 'notes',
  transcript: 'transcript'
} as const;

export type MeetingTab = (typeof MEETING_TABS)[keyof typeof MEETING_TABS];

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
  openPopup: meetingMessages.controls.openPopupHint,
  tracks: meetingMessages.panel.tracksLabel,
  elapsed: meetingMessages.elapsedLabel,
  unavailableHint: meetingMessages.tracks.unavailableHint,
  silentHint: meetingMessages.tracks.silentHint
} as const;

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
  // The kind picked before the start; `null` follows the stored kind.
  const [pickedKind, setPickedKind] = useState<MeetingKind | null>(null);
  const isEnded = stored !== null && stored.status === MEETING_STATUSES.ended;
  const levels = useMeetingLevel(
    stored?.id ?? '',
    stored !== null && stored.status === MEETING_STATUSES.recording
  );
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

  const kind = pickedKind ?? stored.kind;
  const elapsed = formatElapsedTime(
    meetingElapsedMilliseconds(stored, recording.now)
  );
  const trackRows = toTrackRows(
    withSystemAudioSilence(tracksFor(stored, kind), levels.isSystemAudioSilent),
    source => voiceMeterBars(levels.history[source]),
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
  const isTranscriptShown = tab === MEETING_TABS.transcript;

  return (
    <>
      {renderWorkspace({
        headerExtra: (
          <>
            <RecordingPanel
              status={stored.status}
              statusLabel={
                isEnded
                  ? meetingMessages.panel.endedTitle
                  : meetingMessages.statusLabels[stored.status]
              }
              elapsed={elapsed}
              kind={kind}
              kindOptions={KIND_OPTIONS}
              tracks={trackRows}
              endedSummary={meetingMessages.panel.endedSummary(
                elapsed,
                meetingMessages.kinds[stored.kind].label
              )}
              labels={PANEL_LABELS}
              isPending={recording.isPending}
              canOpenPopup={
                stored.status === MEETING_STATUSES.recording ||
                stored.status === MEETING_STATUSES.paused
              }
              onKindChange={setPickedKind}
              onStart={() =>
                void runCommand(async () => {
                  const started = await recording.start(kind);
                  // The floating controls appear with the recording; a failure to show them is not fatal.
                  void showMeetingPopup(started.id).catch(() => undefined);
                  return started;
                })
              }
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
        )
      })}
    </>
  );
}
