import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import './meeting-action-button.css';

/**
 * - start: a quiet outlined button whose record dot is the only red
 *   (Start recording, inside a note).
 * - neutral: soft gray (Pause, Resume).
 * - stop: red tinted (Stop recording).
 */
export const ACTION_BUTTON_VARIANTS = {
  start: 'start',
  neutral: 'neutral',
  stop: 'stop'
} as const;

export type ActionButtonVariant =
  (typeof ACTION_BUTTON_VARIANTS)[keyof typeof ACTION_BUTTON_VARIANTS];

export const ACTION_BUTTON_SIZES = {
  compact: 'compact',
  regular: 'regular'
} as const;

export type ActionButtonSize =
  (typeof ACTION_BUTTON_SIZES)[keyof typeof ACTION_BUTTON_SIZES];

export interface MeetingActionButtonProps {
  icon: IconName;
  label: string;
  variant: ActionButtonVariant;
  /** `compact` is 28 px tall (the block's row), `regular` 36 px. */
  size?: ActionButtonSize;
  /** Stretches to the width of its container slot. */
  isBlock?: boolean;
  /** Keyboard shortcut announced to assistive tech (`aria-keyshortcuts`). */
  shortcut?: string;
  title?: string;
  disabled?: boolean;
  onClick: () => void;
}

/** Icon plus text label: the recording actions are never icon-only. Pure props. */
export function MeetingActionButton({
  icon,
  label,
  variant,
  size = ACTION_BUTTON_SIZES.regular,
  isBlock = false,
  shortcut,
  title,
  disabled = false,
  onClick
}: MeetingActionButtonProps) {
  // Pause and play are solid glyphs already; the stop square and the record dot are filled here.
  const isFilled = icon === 'stopSquare' || icon === 'record';
  const iconSize = size === ACTION_BUTTON_SIZES.compact ? 15 : 18;
  return (
    <button
      type="button"
      className={[
        'meeting-action-button',
        `meeting-action-button--${variant}`,
        `meeting-action-button--${size}`,
        isBlock ? 'meeting-action-button--block' : ''
      ]
        .filter(Boolean)
        .join(' ')}
      aria-keyshortcuts={shortcut}
      title={title}
      disabled={disabled}
      onClick={onClick}
    >
      {isFilled ? (
        <Icon name={icon} size={iconSize} fill="currentColor" />
      ) : (
        <Icon name={icon} size={iconSize} />
      )}
      <span className="meeting-action-button__label">{label}</span>
    </button>
  );
}
