import { Icon } from '@/shared/ui/atoms/icon';
import './note-child-toggle.css';

export interface NoteChildToggleProps {
  isExpanded: boolean;
  /** Accessible name, e.g. "Toggle subpages of Plan". */
  label: string;
  onToggle: () => void;
}

/** Chevron that shows or hides a note's child pages. Native button: Enter and Space toggle. */
export function NoteChildToggle({
  isExpanded,
  label,
  onToggle
}: NoteChildToggleProps) {
  return (
    <button
      type="button"
      className="note-child-toggle"
      aria-expanded={isExpanded}
      aria-label={label}
      onClick={onToggle}
    >
      <Icon
        name="chevronRight"
        size={12}
        className={
          isExpanded
            ? 'note-child-toggle__chevron note-child-toggle__chevron--open'
            : 'note-child-toggle__chevron'
        }
      />
    </button>
  );
}
