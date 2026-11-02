import { Icon } from '@/shared/ui/atoms/icon';
import './quick-note-send-button.css';

export interface QuickNoteSendButtonProps {
  label: string;
  disabled: boolean;
  onPress: () => void;
}

/** Round accent button with an up arrow; placement belongs to the molecule. */
export function QuickNoteSendButton({
  label,
  disabled,
  onPress
}: QuickNoteSendButtonProps) {
  return (
    <button
      type="button"
      className="quick-note-send"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onPress}
    >
      <Icon name="arrowUp" size={18} />
    </button>
  );
}
