import type { MouseEvent } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import './back-to-top-button.css';

export interface BackToTopButtonProps {
  /** Accessible name; also shown as a tooltip. */
  label: string;
  /** Hidden buttons fade out and leave the tab order. */
  isVisible: boolean;
  /** `isKeyboard` is true when activated without a pointer (Enter/Space). */
  onActivate: (isKeyboard: boolean) => void;
}

/** Round floating arrow-up button; placement belongs to the parent. */
export function BackToTopButton({
  label,
  isVisible,
  onActivate
}: BackToTopButtonProps) {
  function handleMouseDown(event: MouseEvent<HTMLButtonElement>) {
    // A pointer click must not take focus (the editor keeps its caret).
    event.preventDefault();
  }

  return (
    <button
      type="button"
      className={`back-to-top${isVisible ? ' back-to-top--visible' : ''}`}
      aria-label={label}
      title={label}
      aria-hidden={isVisible ? undefined : true}
      tabIndex={isVisible ? 0 : -1}
      onMouseDown={handleMouseDown}
      onClick={event => onActivate(event.detail === 0)}
    >
      <Icon name="arrowUp" size={18} />
    </button>
  );
}
