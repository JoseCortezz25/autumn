import type { Ref } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import './meeting-icon-button.css';

/**
 * - ghost: borderless, for secondary actions (expand, collapse, pop out).
 * - toggle: a mute; `pressed` (muted) turns it red.
 * - stop: red tinted disc with a solid square.
 */
export const ICON_BUTTON_TONES = {
  ghost: 'ghost',
  toggle: 'toggle',
  stop: 'stop'
} as const;

export type IconButtonTone =
  (typeof ICON_BUTTON_TONES)[keyof typeof ICON_BUTTON_TONES];

/** `regular` is 32 px (floating controls), `small` 28 px (the block's row). */
export const ICON_BUTTON_SIZES = {
  regular: 'regular',
  small: 'small'
} as const;

export type IconButtonSize =
  (typeof ICON_BUTTON_SIZES)[keyof typeof ICON_BUTTON_SIZES];

export interface MeetingIconButtonProps {
  icon: IconName;
  /** Accessible name. */
  label: string;
  /** Tooltip; defaults to the label. */
  title?: string;
  /** Keyboard shortcut announced to assistive tech (`aria-keyshortcuts`). */
  shortcut?: string;
  tone?: IconButtonTone;
  size?: IconButtonSize;
  /** Toggle state, announced as `aria-pressed`. */
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  ref?: Ref<HTMLButtonElement>;
}

/** Round icon control (32 or 28 px) with a 16-18 px glyph. Pure props. */
export function MeetingIconButton({
  icon,
  label,
  title,
  shortcut,
  tone = ICON_BUTTON_TONES.ghost,
  size = ICON_BUTTON_SIZES.regular,
  pressed,
  disabled = false,
  onClick,
  ref
}: MeetingIconButtonProps) {
  const isStop = tone === ICON_BUTTON_TONES.stop;
  const glyph = size === ICON_BUTTON_SIZES.small ? 16 : 18;
  return (
    <button
      ref={ref}
      type="button"
      className={`meeting-icon-button meeting-icon-button--${tone} meeting-icon-button--${size}`}
      aria-label={label}
      aria-keyshortcuts={shortcut}
      aria-pressed={pressed}
      title={title ?? label}
      disabled={disabled}
      onClick={onClick}
    >
      {isStop ? (
        <Icon name={icon} size={glyph - 2} fill="currentColor" />
      ) : (
        <Icon name={icon} size={glyph} />
      )}
    </button>
  );
}
