import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import { NoteIconGlyph } from '@/features/notes';
import './command-palette-option.css';

export interface CommandPaletteOptionProps {
  id: string;
  label: string;
  icon: IconName;
  isNote?: boolean;
  noteIcon?: string | null;
  noteIconColor?: string | null;
  /** Muted text after the label (a group name, "Current"). */
  hint?: string;
  /** Right-aligned muted text: a shortcut or a timestamp. */
  trailing?: string;
  /** `trailing` is a keyboard shortcut (rendered as `<kbd>`). */
  isShortcut: boolean;
  isActive: boolean;
  /** The pointer moved over the row: make it the active one. */
  onActivate: () => void;
  onSelect: () => void;
}

/**
 * One `role="option"` row of the palette listbox. It never takes focus: the
 * search input keeps it and points at the active row with
 * `aria-activedescendant`.
 */
export function CommandPaletteOption({
  id,
  label,
  icon,
  isNote = false,
  noteIcon,
  noteIconColor,
  hint,
  trailing,
  isShortcut,
  isActive,
  onActivate,
  onSelect
}: CommandPaletteOptionProps) {
  return (
    <div
      id={id}
      role="option"
      aria-selected={isActive}
      className={
        isActive
          ? 'command-palette-option command-palette-option--active'
          : 'command-palette-option'
      }
      // `mousemove`, not `mouseenter`: rows scrolled under a still pointer by
      // the keyboard must not steal the active row.
      onMouseMove={isActive ? undefined : onActivate}
      // Keep focus (and the caret) in the search input.
      onMouseDown={event => event.preventDefault()}
      onClick={onSelect}
    >
      {isNote ? (
        <NoteIconGlyph
          icon={noteIcon}
          color={noteIconColor}
          size={16}
          className="command-palette-option__icon"
        />
      ) : (
        <Icon name={icon} size={16} className="command-palette-option__icon" />
      )}
      <span className="command-palette-option__text">
        <span className="command-palette-option__label">{label}</span>
        {hint ? (
          <span className="command-palette-option__hint">{hint}</span>
        ) : null}
      </span>
      {trailing ? (
        isShortcut ? (
          <kbd className="command-palette-option__kbd">{trailing}</kbd>
        ) : (
          <span className="command-palette-option__meta">{trailing}</span>
        )
      ) : null}
    </div>
  );
}
