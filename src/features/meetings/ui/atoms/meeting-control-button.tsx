import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import './meeting-control-button.css';

export const CONTROL_BUTTON_TONES = {
  default: 'default',
  record: 'record'
} as const;

export type ControlButtonTone =
  (typeof CONTROL_BUTTON_TONES)[keyof typeof CONTROL_BUTTON_TONES];

export interface MeetingControlButtonProps {
  icon: IconName;
  /** Accessible name and tooltip. */
  label: string;
  /** Only `record` carries color (the red dot); every other tone stays muted. */
  tone?: ControlButtonTone;
  disabled?: boolean;
  onClick: () => void;
}

/** Icon-only, borderless control; muted until hover or focus. */
export function MeetingControlButton({
  icon,
  label,
  tone = CONTROL_BUTTON_TONES.default,
  disabled = false,
  onClick
}: MeetingControlButtonProps) {
  return (
    <button
      type="button"
      className={`meeting-control-button meeting-control-button--${tone}`}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={icon} size={14} />
    </button>
  );
}
