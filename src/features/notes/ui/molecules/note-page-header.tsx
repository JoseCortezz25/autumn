import { useRef, useState } from 'react';
import type { Ref } from 'react';
import { MenuPopover } from '@/shared/ui/molecules/menu-popover';
import type { MenuEntry } from '@/shared/ui/molecules/menu-popover';
import { resolveNoteIconColor } from '../../model/note-icon';
import type { NoteIconColor } from '../../model/note-icon';
import { NoteIconGlyph } from '../atoms/note-icon-glyph';
import { NoteTitleInput } from '../atoms/note-title-input';
import type { NoteTitleInputProps } from '../atoms/note-title-input';
import { NoteIconPicker } from './note-icon-picker';
import type { NoteIconPickerLabels } from './note-icon-picker';
import './note-page-header.css';

export interface NotePageHeaderProps {
  /** Phosphor Duotone icon slug of the note, or `null` for the default icon. */
  noteIcon: string | null;
  /** Palette tint color of the note icon, or `null` for default. */
  noteIconColor: string | null;
  /** Accessible name and hover title of the interactive icon button. */
  iconChangeLabel: string;
  pickerLabels: NoteIconPickerLabels;
  onIconChange: (icon: string | null, iconColor: NoteIconColor | null) => void;
  titleRef: Ref<HTMLTextAreaElement>;
  titleProps: Omit<NoteTitleInputProps, 'ref'>;
  /** Creation date under the title: visible text and ISO `dateTime`. */
  created?: { label: string; dateTime: string };
}

/**
 * The page header shared by every note: interactive icon tile (opens the
 * icon picker popover), editable title, and creation date.
 */
export function NotePageHeader({
  noteIcon,
  noteIconColor,
  iconChangeLabel,
  pickerLabels,
  onIconChange,
  titleRef,
  titleProps,
  created
}: NotePageHeaderProps) {
  const [isPickerOpen, setPickerOpen] = useState(false);
  const iconTriggerRef = useRef<HTMLButtonElement>(null);
  const resolvedColor = resolveNoteIconColor(noteIconColor);

  const pickerEntries: MenuEntry[] = [
    {
      kind: 'custom',
      id: 'note-icon-picker',
      render: close => (
        <NoteIconPicker
          selectedIcon={noteIcon}
          selectedColor={noteIconColor}
          labels={pickerLabels}
          onChange={(icon, color, options) => {
            onIconChange(icon, color);
            if (options?.close) {
              close();
            }
          }}
        />
      )
    }
  ];

  return (
    <div className="note-page-header">
      <button
        ref={iconTriggerRef}
        type="button"
        className="workspace__icon"
        data-note-icon-tile-color={resolvedColor}
        title={iconChangeLabel}
        aria-label={iconChangeLabel}
        aria-haspopup="dialog"
        aria-expanded={isPickerOpen}
        onClick={() => setPickerOpen(isOpen => !isOpen)}
      >
        <NoteIconGlyph icon={noteIcon} color={noteIconColor} size={26} />
      </button>
      <MenuPopover
        triggerLabel={iconChangeLabel}
        entries={pickerEntries}
        role="dialog"
        panelClassName="note-icon-picker__panel"
        showTrigger={false}
        anchorRef={iconTriggerRef}
        isOpen={isPickerOpen}
        onOpenChange={setPickerOpen}
      />
      <NoteTitleInput ref={titleRef} {...titleProps} />
      {created ? (
        <time className="note-page-header__created" dateTime={created.dateTime}>
          {created.label}
        </time>
      ) : null}
    </div>
  );
}
