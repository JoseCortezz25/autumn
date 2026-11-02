import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import './meeting-popup-icon-button.css';

export const POPUP_BUTTON_TONES = {
  primary: 'primary',
  secondary: 'secondary',
  stop: 'stop',
  record: 'record'
} as const;

export type PopupButtonTone =
  (typeof POPUP_BUTTON_TONES)[keyof typeof POPUP_BUTTON_TONES];

export interface MeetingPopupIconButtonProps {
  icon: IconName;
  /** Accessible name. */
  label: string;
  /** Tooltip text; the molecule passes the label with its shortcut. */
  title?: string;
  /** Keyboard shortcut announced to assistive tech. */
  shortcut?: string;
  tone?: PopupButtonTone;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

/**
 * Round control of the popup pill. `primary` is the soft neutral disc (pause,
 * resume), `secondary` a small ghost button (microphone), `stop` a light red
 * tinted disc whose icon is a red rounded square.
 */
export function MeetingPopupIconButton({
  icon,
  label,
  title,
  shortcut,
  tone = POPUP_BUTTON_TONES.primary,
  pressed,
  disabled = false,
  onClick
}: MeetingPopupIconButtonProps) {
  const isStop = tone === POPUP_BUTTON_TONES.stop;
  return (
    <button
      type="button"
      className={`meeting-popup-icon-button meeting-popup-icon-button--${tone}`}
      aria-label={label}
      aria-keyshortcuts={shortcut}
      aria-pressed={pressed}
      title={title ?? label}
      disabled={disabled}
      onClick={onClick}
    >
      {isStop ? (
        <Icon name={icon} size={14} fill="currentColor" />
      ) : (
        <Icon name={icon} size={16} />
      )}
    </button>
  );
}
