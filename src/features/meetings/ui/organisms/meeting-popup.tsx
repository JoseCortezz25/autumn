import { useEffect, useState } from 'react';
import { useTheme } from '@/features/theme/hooks/use-theme';
import { hideMeetingPopup } from '../../api/meeting-client';
import { startMeetingPopupDragging } from '../../api/meeting-window-client';
import type { MeetingDto } from '../../api/meeting.contracts';
import { MEETING_STATUSES } from '../../api/meeting.contracts';
import { useMeetingPolling } from '../../hooks/use-meeting-polling';
import { useMeetingLevel } from '../../hooks/use-meeting-level';
import { useMeetingRecording } from '../../hooks/use-meeting-recording';
import {
  POPUP_CONTROL_KINDS,
  POPUP_KEY_ACTIONS,
  meetingIdFromSearch,
  popupControlsFor,
  popupKeyAction
} from '../../model/meeting-popup';
import { isVoiceMeterLive, voiceMeterBars } from '../../model/voice-meter';
import {
  formatElapsedTime,
  meetingElapsedMilliseconds
} from '../../model/recording-state';
import { meetingMessages } from '../../messages';
import { MeetingPopupBar } from '../molecules/meeting-popup-bar';
import type { MeetingPopupBarLabels } from '../molecules/meeting-popup-bar';
import './meeting-popup.css';

const POPUP_LABELS: MeetingPopupBarLabels = {
  elapsed: meetingMessages.elapsedLabel,
  record: meetingMessages.controls.record,
  pause: meetingMessages.controls.pause,
  resume: meetingMessages.controls.resume,
  mute: meetingMessages.controls.mute,
  unmute: meetingMessages.controls.unmute,
  stop: meetingMessages.controls.stop,
  level: meetingMessages.popup.level,
  shortcuts: meetingMessages.popup.shortcuts,
  withShortcut: meetingMessages.popup.withShortcut,
  barLabel: meetingMessages.popup.label
};

/**
 * Floating meeting controls (second window of this bundle, `?window=meeting-popup`).
 * It shows while the meeting records or is paused and hides itself when the
 * meeting is draft, ended or gone. Only the buttons that apply to the current
 * state are rendered (`popupControlsFor`). Its keyboard contract is in
 * `model/meeting-popup.ts`: Space pauses or resumes, M toggles mute, Escape
 * hides the popup (the recording keeps running; only Stop ends it).
 */
export function MeetingPopup() {
  const meetingId = meetingIdFromSearch(window.location.search);
  if (meetingId === null) {
    return null;
  }
  return <MeetingPopupContent meetingId={meetingId} />;
}

function MeetingPopupContent({ meetingId }: { meetingId: string }) {
  // Mirrors the persisted theme onto <html data-theme> for this window.
  useTheme();
  const polling = useMeetingPolling(meetingId);
  const meeting = polling.meeting;
  const isLive =
    meeting !== null &&
    (meeting.status === MEETING_STATUSES.recording ||
      meeting.status === MEETING_STATUSES.paused);
  const recording = useMeetingRecording(
    meetingId,
    meeting !== null && meeting.runningSince !== null
  );
  const isMeterLive =
    meeting !== null && isVoiceMeterLive(meeting.status, meeting.isMuted);
  const meterLevel = useMeetingLevel(meetingId, isMeterLive);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const shouldHide = polling.isGone || (meeting !== null && !isLive);

  useEffect(() => {
    if (shouldHide) {
      void hideMeetingPopup().catch(() => undefined);
    }
  }, [shouldHide]);

  async function run(command: () => Promise<MeetingDto>) {
    try {
      polling.applyMeeting(await command());
      setErrorMessage(null);
    } catch {
      setErrorMessage(meetingMessages.popup.failed);
    }
  }

  const isPaused = meeting?.status === MEETING_STATUSES.paused;
  // Every action is ignored while a recording command is in flight.
  const startRecording = () => {
    if (!recording.isPending) void run(recording.start);
  };
  const togglePause = () => {
    if (!recording.isPending)
      void run(isPaused ? recording.resume : recording.pause);
  };
  const toggleMute = () => {
    if (!recording.isPending) void run(recording.toggleMute);
  };
  const stop = () => {
    if (!recording.isPending) void run(recording.stop);
  };
  const hide = () => void hideMeetingPopup().catch(() => undefined);
  const startDrag = () => void startMeetingPopupDragging();
  const controls =
    meeting === null ? [] : popupControlsFor(meeting.status, meeting.isMuted);
  const hasPauseControl = controls.some(
    kind =>
      kind === POPUP_CONTROL_KINDS.pause || kind === POPUP_CONTROL_KINDS.resume
  );
  const hasMuteControl = controls.some(
    kind =>
      kind === POPUP_CONTROL_KINDS.mute || kind === POPUP_CONTROL_KINDS.unmute
  );

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const action = popupKeyAction({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        repeat: event.repeat
      });
      if (action === null) {
        return;
      }
      event.preventDefault();
      if (action === POPUP_KEY_ACTIONS.hide) {
        hide();
        return;
      }
      // Space and M act only when the state renders the matching button.
      if (action === POPUP_KEY_ACTIONS.togglePause) {
        if (hasPauseControl) {
          togglePause();
        }
      } else if (hasMuteControl) {
        toggleMute();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  if (meeting === null || !isLive) {
    return null;
  }

  const elapsed = formatElapsedTime(
    meetingElapsedMilliseconds(meeting, recording.now)
  );
  return (
    <div className="meeting-popup">
      <MeetingPopupBar
        elapsed={elapsed}
        levelBars={voiceMeterBars(isMeterLive ? meterLevel : 0)}
        resting={!isMeterLive}
        controls={controls}
        labels={POPUP_LABELS}
        onRecord={startRecording}
        onTogglePause={togglePause}
        onToggleMute={toggleMute}
        onStop={stop}
        onDragStart={startDrag}
      />
      {errorMessage ? (
        <p role="alert" className="meeting-popup__error">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
