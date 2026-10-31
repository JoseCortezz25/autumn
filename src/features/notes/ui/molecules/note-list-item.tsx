import type { DragEvent } from 'react';
import { MenuPopover } from '@/shared/ui/molecules/menu-popover';
import type { MenuEntry } from '@/shared/ui/molecules/menu-popover';
import './note-list-item.css';

export const NOTE_DRAG_MIME = 'application/x-notacion-note';

export interface NoteListItemProps {
  noteId: string;
  title: string;
  /** Hover tooltip (the note's last update); not shown inline. */
  tooltip: string;
  isSelected: boolean;
  menuLabel: string;
  menuEntries: ReadonlyArray<MenuEntry>;
  onSelect: (noteId: string) => void;
  /** Double click or Cmd/Ctrl+click: open the note in its own tab. */
  onSelectInNewTab?: (noteId: string) => void;
}

export function NoteListItem({
  noteId,
  title,
  tooltip,
  isSelected,
  menuLabel,
  menuEntries,
  onSelect,
  onSelectInNewTab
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
        title={tooltip}
        onClick={event => {
          if (onSelectInNewTab && (event.metaKey || event.ctrlKey)) {
            onSelectInNewTab(noteId);
          } else {
            onSelect(noteId);
          }
        }}
        onDoubleClick={() => onSelectInNewTab?.(noteId)}
      >
        <span className="note-item__title">{title}</span>
      </button>
      <MenuPopover
        triggerLabel={menuLabel}
        entries={menuEntries}
        triggerClassName="note-item__menu"
      />
    </div>
  );
}
