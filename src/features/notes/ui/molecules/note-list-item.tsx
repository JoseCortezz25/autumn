import type { DragEvent } from 'react';
import type { CSSProperties } from 'react';
import { MenuPopover } from '@/shared/ui/molecules/menu-popover';
import type { MenuEntry } from '@/shared/ui/molecules/menu-popover';
import { setNoteDragData } from '@/shared/dnd/note-drag';
import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import { NoteChildToggle } from '../atoms/note-child-toggle';
import './note-list-item.css';

export interface NoteListItemChildToggle {
  isExpanded: boolean;
  label: string;
  onToggle: () => void;
}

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
  /** Nesting level in the page tree (0 for top-level and flat lists). */
  depth?: number;
  /** Shows the chevron of a note that has child pages; without it a spacer keeps titles aligned. */
  childToggle?: NoteListItemChildToggle;
  /** Leading icon that tells the note's kind (a meeting shows a microphone). */
  icon?: IconName;
}

export function NoteListItem({
  noteId,
  title,
  tooltip,
  isSelected,
  menuLabel,
  menuEntries,
  onSelect,
  onSelectInNewTab,
  depth = 0,
  childToggle,
  icon
}: NoteListItemProps) {
  function handleDragStart(event: DragEvent<HTMLDivElement>) {
    setNoteDragData(event.dataTransfer, noteId);
  }

  const style = { '--note-depth': depth } as CSSProperties;

  return (
    <div
      className={isSelected ? 'note-item note-item--selected' : 'note-item'}
      data-note-id={noteId}
      draggable
      style={style}
      onDragStart={handleDragStart}
    >
      {childToggle ? (
        <NoteChildToggle
          isExpanded={childToggle.isExpanded}
          label={childToggle.label}
          onToggle={childToggle.onToggle}
        />
      ) : (
        <span className="note-item__spacer" aria-hidden="true" />
      )}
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
        {icon ? (
          <Icon name={icon} size={14} className="note-item__icon" />
        ) : null}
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
