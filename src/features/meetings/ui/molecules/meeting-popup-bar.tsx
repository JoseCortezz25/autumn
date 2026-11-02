import type { MouseEvent } from 'react';
import { MeetingElapsedLabel } from '../atoms/meeting-elapsed-label';
import {
  MeetingPopupIconButton,
  POPUP_BUTTON_TONES
} from '../atoms/meeting-popup-icon-button';
import { MeetingVoiceMeter } from '../atoms/meeting-voice-meter';
import type { PopupControlKind } from '../../model/meeting-popup';
import { POPUP_CONTROL_KINDS } from '../../model/meeting-popup';
import './meeting-popup-bar.css';

export interface MeetingPopupBarLabels {
  elapsed: string;
  record: string;
  pause: string;
  resume: string;
  mute: string;
  unmute: string;
  stop: string;
  level: string;
  shortcuts: { pause: string; mute: string };
  withShortcut: (label: string, shortcut: string) => string;
  barLabel: string;
}

export interface MeetingPopupBarProps {
  elapsed: string;
  /** Bar heights of the voice meter, 0..1 each. */
  levelBars: readonly number[];
  /** Paused or muted: the voice bars rest flat. */
  resting: boolean;
  /** Buttons the state renders (`popupControlsFor`); the layout slots them. */
  controls: readonly PopupControlKind[];
  labels: MeetingPopupBarLabels;
  onRecord: () => void;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onStop: () => void;
  /** Starts the window drag from the pill background (never from a button). */
  onDragStart: () => void;
}

/**
 * The popup pill: pause or resume and microphone on the left, the voice
 * visualizer with the elapsed time in the middle, stop on the right. Only the
 * controls the state renders appear. The whole pill is the drag area: a press
 * on its background starts the window drag, a press on a button does not.
 */
export function MeetingPopupBar({
  elapsed,
  levelBars,
  resting,
  controls,
  labels,
  onRecord,
  onTogglePause,
  onToggleMute,
  onStop,
  onDragStart
}: MeetingPopupBarProps) {
  const recordKind = findKind(controls, [POPUP_CONTROL_KINDS.record]);
  const pauseKind = findKind(controls, [
    POPUP_CONTROL_KINDS.pause,
    POPUP_CONTROL_KINDS.resume
  ]);
  const muteKind = findKind(controls, [
    POPUP_CONTROL_KINDS.mute,
    POPUP_CONTROL_KINDS.unmute
  ]);
  const hasStop = controls.includes(POPUP_CONTROL_KINDS.stop);

  function handleMouseDown(event: MouseEvent<HTMLDivElement>) {
    if (event.button !== 0) {
      return;
    }
    if (event.target instanceof Element && event.target.closest('button')) {
      return;
    }
    onDragStart();
  }

  return (
    <div
      className="meeting-popup-bar"
      role="group"
      aria-label={labels.barLabel}
      onMouseDown={handleMouseDown}
    >
      <div className="meeting-popup-bar__leading">
        {recordKind ? (
          <MeetingPopupIconButton
            icon="recordDot"
            label={labels.record}
            tone={POPUP_BUTTON_TONES.record}
            onClick={onRecord}
          />
        ) : null}
        {pauseKind ? (
          <MeetingPopupIconButton
            icon={pauseKind === POPUP_CONTROL_KINDS.pause ? 'pause' : 'play'}
            label={
              pauseKind === POPUP_CONTROL_KINDS.pause
                ? labels.pause
                : labels.resume
            }
            title={labels.withShortcut(
              pauseKind === POPUP_CONTROL_KINDS.pause
                ? labels.pause
                : labels.resume,
              labels.shortcuts.pause
            )}
            shortcut={labels.shortcuts.pause}
            onClick={onTogglePause}
          />
        ) : null}
        {muteKind ? (
          <MeetingPopupIconButton
            icon={muteKind === POPUP_CONTROL_KINDS.unmute ? 'micOff' : 'mic'}
            label={
              muteKind === POPUP_CONTROL_KINDS.unmute
                ? labels.unmute
                : labels.mute
            }
            title={labels.withShortcut(
              muteKind === POPUP_CONTROL_KINDS.unmute
                ? labels.unmute
                : labels.mute,
              labels.shortcuts.mute
            )}
            shortcut={labels.shortcuts.mute}
            tone={POPUP_BUTTON_TONES.secondary}
            pressed={muteKind === POPUP_CONTROL_KINDS.unmute}
            onClick={onToggleMute}
          />
        ) : null}
      </div>
      <div className="meeting-popup-bar__meter">
        <MeetingVoiceMeter
          bars={levelBars}
          resting={resting}
          label={labels.level}
        />
        <MeetingElapsedLabel value={elapsed} label={labels.elapsed} />
      </div>
      {hasStop ? (
        <MeetingPopupIconButton
          icon="stopSquare"
          label={labels.stop}
          tone={POPUP_BUTTON_TONES.stop}
          onClick={onStop}
        />
      ) : null}
    </div>
  );
}

function findKind(
  controls: readonly PopupControlKind[],
  kinds: readonly PopupControlKind[]
): PopupControlKind | null {
  return controls.find(kind => kinds.includes(kind)) ?? null;
}
