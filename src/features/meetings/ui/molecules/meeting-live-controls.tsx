import type { ReactNode, Ref } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import {
  ICON_BUTTON_SIZES,
  ICON_BUTTON_TONES,
  MeetingIconButton
} from '../atoms/meeting-icon-button';
import {
  ACTION_BUTTON_SIZES,
  ACTION_BUTTON_VARIANTS,
  MeetingActionButton
} from '../atoms/meeting-action-button';
import { MeetingTrackMeter } from '../atoms/meeting-track-meter';
import type { AudioSource } from '../../api/meeting.contracts';
import { AUDIO_SOURCES } from '../../api/meeting.contracts';
import { TRACK_STATES } from '../../model/meeting-tracks';
import type { TrackRow } from '../../model/meeting-tracks';
import type { VoiceMeterHandle } from '../../model/voice-meter';
import './meeting-live-controls.css';

export interface MeetingLiveControlsLabels {
  pause: string;
  resume: string;
  /** Visible label of Stop ("Stop"). */
  stop: string;
  /** Its full name ("Stop recording"). */
  stopTitle: string;
  tracks: string;
}

export interface MeetingLiveControlsProps {
  isPaused: boolean;
  /** The running timer (its own component, so its ticks re-render only it). */
  timer: ReactNode;
  tracks: readonly TrackRow[];
  /** Feeds each track's meter (see `useMeetingLevel`). */
  meterRefs?: Readonly<Record<AudioSource, Ref<VoiceMeterHandle>>>;
  labels: MeetingLiveControlsLabels;
  isPending: boolean;
  onTogglePause: () => void;
  onStop: () => void;
  onToggleMute: (source: AudioSource) => void;
}

function sourceIcon(source: AudioSource, isMuted: boolean): IconName {
  if (source === AUDIO_SOURCES.microphone) {
    return isMuted ? 'micOff' : 'mic';
  }
  return isMuted ? 'speakerOff' : 'speaker';
}

/**
 * A live recording in the block's row: the timer, one meter per track (the
 * hero, led by that track's mute toggle), Pause or Resume, and Stop, the
 * one primary action. A track that is not recorded, or heard as silence,
 * says so in place of its meter. The caller announces the status (the dot
 * and the timer show it). Pure props.
 */
export function MeetingLiveControls({
  isPaused,
  timer,
  tracks,
  meterRefs,
  labels,
  isPending,
  onTogglePause,
  onStop,
  onToggleMute
}: MeetingLiveControlsProps) {
  return (
    <div
      className={
        isPaused
          ? 'meeting-live-controls meeting-live-controls--paused'
          : 'meeting-live-controls'
      }
    >
      <span className="meeting-live-controls__timer">{timer}</span>
      <div
        className="meeting-live-controls__tracks"
        role="group"
        aria-label={labels.tracks}
      >
        {tracks.map(track => {
          const hasNotice =
            track.state === TRACK_STATES.unavailable ||
            track.state === TRACK_STATES.silent;
          return (
            <div
              key={track.source}
              className={`meeting-live-controls__track meeting-live-controls__track--${track.source} meeting-live-controls__track--${track.state}`}
            >
              {track.canToggleMute ? (
                <MeetingIconButton
                  icon={sourceIcon(track.source, track.isMuted)}
                  label={track.muteLabel}
                  tone={ICON_BUTTON_TONES.toggle}
                  size={ICON_BUTTON_SIZES.small}
                  pressed={track.isMuted}
                  disabled={isPending}
                  onClick={() => onToggleMute(track.source)}
                />
              ) : (
                <span
                  className="meeting-live-controls__track-icon"
                  aria-hidden="true"
                >
                  <Icon
                    name={
                      hasNotice ? 'warning' : sourceIcon(track.source, false)
                    }
                    size={16}
                  />
                </span>
              )}
              {hasNotice ? (
                <span
                  className="meeting-live-controls__track-state"
                  title={track.detail}
                >
                  {track.stateLabel}
                </span>
              ) : (
                <MeetingTrackMeter
                  ref={meterRefs?.[track.source]}
                  tone={track.source}
                  isResting={track.state !== TRACK_STATES.live}
                  label={track.meterLabel}
                />
              )}
            </div>
          );
        })}
      </div>
      <div className="meeting-live-controls__actions">
        <MeetingIconButton
          icon={isPaused ? 'play' : 'pause'}
          label={isPaused ? labels.resume : labels.pause}
          size={ICON_BUTTON_SIZES.small}
          disabled={isPending}
          onClick={onTogglePause}
        />
        <MeetingActionButton
          icon="stopSquare"
          variant={ACTION_BUTTON_VARIANTS.stop}
          size={ACTION_BUTTON_SIZES.compact}
          label={labels.stop}
          title={labels.stopTitle}
          disabled={isPending}
          onClick={onStop}
        />
      </div>
    </div>
  );
}
