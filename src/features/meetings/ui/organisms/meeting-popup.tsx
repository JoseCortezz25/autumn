import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useTheme } from '@/features/theme/hooks/use-theme';
import { hideMeetingPopup } from '../../api/meeting-client';
import { startMeetingPopupDragging } from '../../api/meeting-window-client';
import type { AudioSource, MeetingDto } from '../../api/meeting.contracts';
import { AUDIO_SOURCES, MEETING_STATUSES } from '../../api/meeting.contracts';
import { useMeetingLevel } from '../../hooks/use-meeting-level';
import { useMeetingPopupVisibility } from '../../hooks/use-meeting-popup-visibility';
import { useMeetingRecording } from '../../hooks/use-meeting-recording';
import { usePopupLayout } from '../../hooks/use-popup-layout';
import { usePopupMeeting } from '../../hooks/use-popup-meeting';
import {
  POPUP_CONTROL_KINDS,
  POPUP_KEY_ACTIONS,
  POPUP_MODES,
  meetingIdFromSearch,
  popupControlsFor,
  popupKeyAction
} from '../../model/meeting-popup';
import {
  popupTrackCount,
  toTrackRows,
  tracksFor,
  withSystemAudioSilence
} from '../../model/meeting-tracks';
import { isVoiceMeterLive } from '../../model/voice-meter';
import { sourceMutesOf } from '../../model/recording-state';
import { meetingMessages, meetingTrackRowLabels } from '../../messages';
import { MeetingPopupCompact } from '../molecules/meeting-popup-compact';
import { MeetingPopupPanel } from '../molecules/meeting-popup-panel';
import { MeetingClock } from './meeting-clock';
import './meeting-popup.css';

const PANEL_LABELS = {
  bar: meetingMessages.popup.label,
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
  level: meetingMessages.popup.level,
  stop: meetingMessages.controls.stop,
  expand: meetingMessages.popup.expand
} as const;

/**
 * Floating meeting controls (second window of this bundle, `?window=meeting-popup`).
 * Rust shows the window while a recording is live and the main window is not
 * focused, and hides it otherwise (`meeting_popup::visibility`); this page
 * only renders the live meeting and reads the level while it is shown. Two
 * layouts, remembered on this device: a compact pill (dot, timer, combined
 * meter, Stop, Expand) and an expanded card (one row per track with its meter
 * and mute, Pause/Resume, Stop); see `usePopupLayout` for the switch. Keyboard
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
  const visibility = useMeetingPopupVisibility();
  const { meeting, applyMeeting } = usePopupMeeting(
    meetingId,
    visibility.isVisible
  );
  const isLive =
    meeting !== null &&
    (meeting.status === MEETING_STATUSES.recording ||
      meeting.status === MEETING_STATUSES.paused);
  const recording = useMeetingRecording(meetingId);
  const levels = useMeetingLevel(
    meetingId,
    visibility.isVisible && meeting?.status === MEETING_STATUSES.recording
  );
  // Sized once the track count is known, so the first resize is the right one.
  const layout = usePopupLayout(
    meeting === null ? 2 : popupTrackCount(meeting),
    visibility.isListening && meeting !== null
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // The Expand / Collapse button. A switch remounts the layout, so focus on
  // the button would fall to the page; it moves to the new layout's button.
  const toggleRef = useRef<HTMLButtonElement>(null);
  const shouldRefocusToggleRef = useRef(false);

  useEffect(() => {
    if (shouldRefocusToggleRef.current) {
      shouldRefocusToggleRef.current = false;
      toggleRef.current?.focus();
    }
  }, [layout.mode]);

  function switchLayout() {
    shouldRefocusToggleRef.current =
      toggleRef.current !== null &&
      document.activeElement === toggleRef.current;
    layout.switchMode();
  }

  async function run(command: () => Promise<MeetingDto>) {
    try {
      applyMeeting(await command());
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

  // Reads the latest state on every key without re-subscribing each render.
  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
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
  });

  useEffect(() => {
    function listener(event: KeyboardEvent) {
      handleKeyDown(event);
    }
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  if (meeting === null || mutes === null || !isLive) {
    return null;
  }

  const timer = (
    <MeetingClock
      meeting={meeting}
      label={meetingMessages.elapsedLabel}
      isTicking={visibility.isVisible}
    />
  );
  const statusLabel = meetingMessages.statusLabels[meeting.status];
  const isMeterLive = isVoiceMeterLive(meeting.status, mutes);
  return (
    <div className={`meeting-popup meeting-popup--${layout.mode}`}>
      <div
        // A new layout mounts fresh, so it plays its entrance.
        key={layout.mode}
        className={`meeting-popup__layout meeting-popup__layout--${layout.phase}`}
      >
        {layout.mode === POPUP_MODES.compact ? (
          <MeetingPopupCompact
            isPaused={isPaused}
            timer={timer}
            meterRef={levels.meters.combined}
            isResting={!isMeterLive}
            labels={{ ...COMPACT_LABELS, status: statusLabel }}
            isPending={recording.isPending}
            onStop={stop}
            onExpand={switchLayout}
            toggleRef={toggleRef}
            onDragStart={startDrag}
          />
        ) : (
          <MeetingPopupPanel
            isPaused={isPaused}
            timer={timer}
            tracks={toTrackRows(
              withSystemAudioSilence(
                tracksFor(meeting),
                levels.isSystemAudioSilent
              ),
              meetingTrackRowLabels
            )}
            meterRefs={levels.meters}
            labels={{ ...PANEL_LABELS, status: statusLabel }}
            isPending={recording.isPending}
            onTogglePause={togglePause}
            onStop={stop}
            onToggleMute={toggleMute}
            onCollapse={switchLayout}
            toggleRef={toggleRef}
            onDragStart={startDrag}
          />
        )}
      </div>
      {errorMessage ? (
        <p role="alert" className="meeting-popup__error">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
