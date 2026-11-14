import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import './meeting-action-button.css';

/**
 * - record: the primary red action (Start recording).
 * - neutral: soft gray (Pause, Resume).
 * - stop: red outline (Stop recording).
 */
export const ACTION_BUTTON_VARIANTS = {
  record: 'record',
  neutral: 'neutral',
  stop: 'stop'
} as const;

export type ActionButtonVariant =
  (typeof ACTION_BUTTON_VARIANTS)[keyof typeof ACTION_BUTTON_VARIANTS];

export const ACTION_BUTTON_SIZES = {
  regular: 'regular',
  large: 'large'
} as const;

export type ActionButtonSize =
  (typeof ACTION_BUTTON_SIZES)[keyof typeof ACTION_BUTTON_SIZES];

export interface MeetingActionButtonProps {
  icon: IconName;
  label: string;
  variant: ActionButtonVariant;
  /** `regular` is 36 px tall, `large` 44 px. */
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
  const iconSize = size === ACTION_BUTTON_SIZES.large ? 20 : 18;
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
