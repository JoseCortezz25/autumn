import type { Ref } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import {
  MeetingIconButton,
  ICON_BUTTON_TONES
} from '../atoms/meeting-icon-button';
import { MeetingTrackMeter } from '../atoms/meeting-track-meter';
import type { AudioSource } from '../../api/meeting.contracts';
import { AUDIO_SOURCES } from '../../api/meeting.contracts';
import { TRACK_STATES } from '../../model/meeting-tracks';
import type { TrackState } from '../../model/meeting-tracks';
import type { VoiceMeterHandle } from '../../model/voice-meter';
import './meeting-track-row.css';

export const TRACK_ROW_DENSITIES = {
  comfortable: 'comfortable',
  compact: 'compact'
} as const;

export type TrackRowDensity =
  (typeof TRACK_ROW_DENSITIES)[keyof typeof TRACK_ROW_DENSITIES];

export interface MeetingTrackRowProps {
  source: AudioSource;
  state: TrackState;
  /** "You" or "Others". */
  name: string;
  /** "Microphone" or "Call audio". */
  detail: string;
  /** Short state text: Live, Muted, Paused, Ready, Not recorded. */
  stateLabel: string;
  /** Feeds this track's meter (see `MeetingTrackMeter`). */
  meterRef?: Ref<VoiceMeterHandle>;
  meterLabel: string;
  /** Why the track is not recorded; shown only in the `unavailable` state. */
  unavailableHint: string;
  /** Why no call audio is heard; shown only in the `silent` state. */
  silentHint: string;
  canToggleMute: boolean;
  isMuted: boolean;
  muteLabel: string;
  muteShortcut?: string;
  muteTitle?: string;
  isMuteDisabled?: boolean;
  density?: TrackRowDensity;
  onToggleMute: () => void;
}

/**
 * One audio track: its identifier (icon, name, state), its own live meter and
 * its own mute toggle, so each side of the meeting reads at a glance. A muted
 * track shows a crossed icon, a dimmed meter and "Muted"; a call whose system
 * audio could not be captured, or is captured as digital silence, shows a
 * warning and why. Pure props.
 */
export function MeetingTrackRow({
  source,
  state,
  name,
  detail,
  stateLabel,
  meterRef,
  meterLabel,
  unavailableHint,
  silentHint,
  canToggleMute,
  isMuted,
  muteLabel,
  muteShortcut,
  muteTitle,
  isMuteDisabled = false,
  density = TRACK_ROW_DENSITIES.comfortable,
  onToggleMute
}: MeetingTrackRowProps) {
  const isMicrophone = source === AUDIO_SOURCES.microphone;
  const isUnavailable = state === TRACK_STATES.unavailable;
  const isSilent = state === TRACK_STATES.silent;
  const notice = isUnavailable ? unavailableHint : isSilent ? silentHint : null;
  const isResting = state !== TRACK_STATES.live;
  const icon =
    notice !== null
      ? 'warning'
      : isMicrophone
        ? isMuted
          ? 'micOff'
          : 'mic'
        : isMuted
          ? 'speakerOff'
          : 'speaker';
  const toggleIcon = isMicrophone
    ? isMuted
      ? 'micOff'
      : 'mic'
    : isMuted
      ? 'speakerOff'
      : 'speaker';
  return (
    <div
      className={`meeting-track-row meeting-track-row--${source} meeting-track-row--${state} meeting-track-row--${density}`}
    >
      <span className="meeting-track-row__badge" aria-hidden="true">
        <Icon name={icon} size={18} />
      </span>
      <span className="meeting-track-row__identity">
        <span className="meeting-track-row__name">{name}</span>
        <span className="meeting-track-row__state">
          {density === TRACK_ROW_DENSITIES.comfortable
            ? `${detail} · ${stateLabel}`
            : stateLabel}
        </span>
      </span>
      {state === TRACK_STATES.ready ? (
        <span className="meeting-track-row__spacer" />
      ) : notice !== null ? (
        <span
          className="meeting-track-row__notice"
          title={notice}
          role={isSilent ? 'status' : undefined}
        >
          {notice}
        </span>
      ) : (
        <MeetingTrackMeter
          ref={meterRef}
          tone={source}
          isResting={isResting}
          label={meterLabel}
        />
      )}
      {canToggleMute ? (
        <MeetingIconButton
          icon={toggleIcon}
          label={muteLabel}
          title={muteTitle}
          shortcut={muteShortcut}
          tone={ICON_BUTTON_TONES.toggle}
          pressed={isMuted}
          disabled={isMuteDisabled}
          onClick={onToggleMute}
        />
      ) : null}
    </div>
  );
}
