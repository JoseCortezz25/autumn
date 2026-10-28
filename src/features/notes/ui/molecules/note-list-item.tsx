import type { DragEvent } from 'react';
import { MenuPopover } from '@/shared/ui/molecules/menu-popover';
import type { MenuEntry } from '@/shared/ui/molecules/menu-popover';
import './note-list-item.css';

export const NOTE_DRAG_MIME = 'application/x-notacion-note';

export interface NoteListItemProps {
  noteId: string;
  title: string;
  timestampLabel: string;
  isSelected: boolean;
  menuLabel: string;
  menuEntries: ReadonlyArray<MenuEntry>;
  onSelect: (noteId: string) => void;
}

export function NoteListItem({
  noteId,
  title,
  timestampLabel,
  isSelected,
  menuLabel,
  menuEntries,
  onSelect
}: NoteListItemProps) {
  function handleDragStart(event: DragEvent<HTMLDivElement>) {
    event.dataTransfer.setData(NOTE_DRAG_MIME, noteId);
    event.dataTransfer.effectAllowed = 'move';
  }

  return (
    <div
      className={isSelected ? 'note-item note-item--selected' : 'note-item'}
      data-note-id={noteId}
      draggable
      onDragStart={handleDragStart}
    >
      <button
        type="button"
        className="note-item__main"
        aria-current={isSelected ? 'page' : undefined}
        onClick={() => onSelect(noteId)}
      >
        <span className="note-item__title">{title}</span>
        <span className="note-item__meta">{timestampLabel}</span>
      </button>
      <MenuPopover
        triggerLabel={menuLabel}
        entries={menuEntries}
        triggerClassName="note-item__menu"
      />
    </div>
  );
}
