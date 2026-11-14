import { useEffect, useState } from 'react';
import { useTheme } from '@/features/theme/hooks/use-theme';
import { hideMeetingPopup } from '../../api/meeting-client';
import {
  resizeMeetingPopup,
  startMeetingPopupDragging
} from '../../api/meeting-window-client';
import type { AudioSource, MeetingDto } from '../../api/meeting.contracts';
import { AUDIO_SOURCES, MEETING_STATUSES } from '../../api/meeting.contracts';
import { useMeetingPolling } from '../../hooks/use-meeting-polling';
import { useMeetingLevel } from '../../hooks/use-meeting-level';
import { useMeetingRecording } from '../../hooks/use-meeting-recording';
import {
  POPUP_CONTROL_KINDS,
  POPUP_KEY_ACTIONS,
  POPUP_MODES,
  meetingIdFromSearch,
  popupControlsFor,
  popupKeyAction,
  readPopupMode,
  toggledPopupMode,
  writePopupMode
} from '../../model/meeting-popup';
import type { PopupMode, PopupModeStorage } from '../../model/meeting-popup';
import {
  popupTrackCount,
  toTrackRows,
  tracksFor,
  withSystemAudioSilence
} from '../../model/meeting-tracks';
import {
  combinedLevels,
  isVoiceMeterLive,
  voiceMeterBars
} from '../../model/voice-meter';
import {
  formatElapsedTime,
  meetingElapsedMilliseconds,
  sourceMutesOf
} from '../../model/recording-state';
import { meetingMessages, meetingTrackRowLabels } from '../../messages';
import { MeetingPopupCompact } from '../molecules/meeting-popup-compact';
import { MeetingPopupPanel } from '../molecules/meeting-popup-panel';
import './meeting-popup.css';

const PANEL_LABELS = {
  bar: meetingMessages.popup.label,
  elapsed: meetingMessages.elapsedLabel,
  pause: meetingMessages.controls.pause,
  resume: meetingMessages.controls.resume,
  stop: meetingMessages.controls.stopShort,
  collapse: meetingMessages.popup.collapse,
  tracks: meetingMessages.panel.tracksLabel,
  unavailableHint: meetingMessages.tracks.unavailableShortHint,
  silentHint: meetingMessages.tracks.silentShortHint,
  shortcuts: meetingMessages.popup.shortcuts,
  withShortcut: meetingMessages.popup.withShortcut
} as const;

const COMPACT_LABELS = {
  bar: meetingMessages.popup.label,
  elapsed: meetingMessages.elapsedLabel,
  level: meetingMessages.popup.level,
  stop: meetingMessages.controls.stop,
  expand: meetingMessages.popup.expand
} as const;

function popupStorage(): PopupModeStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Floating meeting controls (second window of this bundle, `?window=meeting-popup`).
 * It shows while the meeting records or is paused and hides itself when the
 * meeting is draft, ended or gone. Two layouts, remembered on this device:
 * a compact pill (dot, timer, combined meter, Stop, Expand) and an expanded
 * card (one row per track with its meter and mute, Pause/Resume, Stop). The
 * window is resized to fit each layout and keeps its position. Keyboard
 * contract (`model/meeting-popup.ts`): Space pauses or resumes, M toggles the
 * microphone mute, S the call-audio mute, Escape hides the popup (the
 * recording keeps running; only Stop ends it).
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
  const levels = useMeetingLevel(
    meetingId,
    meeting !== null && meeting.status === MEETING_STATUSES.recording
  );
  const [mode, setMode] = useState<PopupMode>(() =>
    readPopupMode(popupStorage())
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const shouldHide = polling.isGone || (meeting !== null && !isLive);
  const trackCount = meeting === null ? 2 : popupTrackCount(meeting);

  useEffect(() => {
    if (shouldHide) {
      void hideMeetingPopup().catch(() => undefined);
    }
  }, [shouldHide]);

  // The native window follows the layout: resize on mode or track count change.
  useEffect(() => {
    void resizeMeetingPopup(mode, trackCount).catch(() => undefined);
  }, [mode, trackCount]);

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
  const togglePause = () => {
    if (!recording.isPending)
      void run(isPaused ? recording.resume : recording.pause);
  };
  const toggleMute = (source: AudioSource) => {
    if (!recording.isPending) void run(() => recording.toggleMute(source));
  };
  const stop = () => {
    if (!recording.isPending) void run(recording.stop);
  };
  const hide = () => void hideMeetingPopup().catch(() => undefined);
  const startDrag = () => void startMeetingPopupDragging();
  const switchMode = () => {
    const next = toggledPopupMode(mode);
    writePopupMode(popupStorage(), next);
    setMode(next);
  };
  const mutes = meeting === null ? null : sourceMutesOf(meeting);
  const controls =
    meeting === null || mutes === null
      ? []
      : popupControlsFor(meeting.status, mutes);
  const hasPauseControl = controls.some(
    kind =>
      kind === POPUP_CONTROL_KINDS.pause || kind === POPUP_CONTROL_KINDS.resume
  );
  const hasMuteControl = controls.some(
    kind =>
      kind === POPUP_CONTROL_KINDS.mute || kind === POPUP_CONTROL_KINDS.unmute
  );
  const hasSystemMuteControl = controls.some(
    kind =>
      kind === POPUP_CONTROL_KINDS.systemMute ||
      kind === POPUP_CONTROL_KINDS.systemUnmute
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
      // Space on a focused button activates that button instead.
      if (
        action === POPUP_KEY_ACTIONS.togglePause &&
        event.target instanceof HTMLButtonElement
      ) {
        return;
      }
      event.preventDefault();
      if (action === POPUP_KEY_ACTIONS.hide) {
        hide();
        return;
      }
      // Space, M and S act only when the state renders the matching control.
      if (action === POPUP_KEY_ACTIONS.togglePause) {
        if (hasPauseControl) {
          togglePause();
        }
      } else if (action === POPUP_KEY_ACTIONS.toggleSystemMute) {
        if (hasSystemMuteControl) {
          toggleMute(AUDIO_SOURCES.system);
        }
      } else if (hasMuteControl) {
        toggleMute(AUDIO_SOURCES.microphone);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  if (meeting === null || mutes === null || !isLive) {
    return null;
  }

  const elapsed = formatElapsedTime(
    meetingElapsedMilliseconds(meeting, recording.now)
  );
  const statusLabel = meetingMessages.statusLabels[meeting.status];
  const isMeterLive = isVoiceMeterLive(meeting.status, mutes);
  return (
    <div className={`meeting-popup meeting-popup--${mode}`}>
      {mode === POPUP_MODES.compact ? (
        <MeetingPopupCompact
          isPaused={isPaused}
          elapsed={elapsed}
          levelBars={voiceMeterBars(
            isMeterLive ? combinedLevels(levels.history) : []
          )}
          isResting={!isMeterLive}
          labels={{ ...COMPACT_LABELS, status: statusLabel }}
          isPending={recording.isPending}
          onStop={stop}
          onExpand={switchMode}
          onDragStart={startDrag}
        />
      ) : (
        <MeetingPopupPanel
          isPaused={isPaused}
          elapsed={elapsed}
          tracks={toTrackRows(
            withSystemAudioSilence(
              tracksFor(meeting),
              levels.isSystemAudioSilent
            ),
            source => voiceMeterBars(levels.history[source]),
            meetingTrackRowLabels
          )}
          labels={{ ...PANEL_LABELS, status: statusLabel }}
          isPending={recording.isPending}
          onTogglePause={togglePause}
          onStop={stop}
          onToggleMute={toggleMute}
          onCollapse={switchMode}
          onDragStart={startDrag}
        />
      )}
      {errorMessage ? (
        <p role="alert" className="meeting-popup__error">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
