import type { DragEvent } from 'react';
import type { CSSProperties } from 'react';
import { MenuPopover } from '@/shared/ui/molecules/menu-popover';
import type { MenuEntry } from '@/shared/ui/molecules/menu-popover';
import { setNoteDragData } from '@/shared/dnd/note-drag';
import { Icon } from '@/shared/ui/atoms/icon';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { NoteChildToggle } from '../atoms/note-child-toggle';
import { NoteIconGlyph } from '../atoms/note-icon-glyph';
import './note-list-item.css';

/** Side of this row a dragged note would land on. */
export type NoteListItemDropPlacement = 'before' | 'after';

/** Drop target handlers of a row that accepts a dragged note (manual order). */
export interface NoteListItemDropTarget {
  /** Shows the indicator line on that side; `null` hides it. */
  placement: NoteListItemDropPlacement | null;
  onDragOver: (event: DragEvent<HTMLDivElement>) => void;
  onDragLeave: (event: DragEvent<HTMLDivElement>) => void;
  onDrop: (event: DragEvent<HTMLDivElement>) => void;
}

export interface NoteListItemChildToggle {
  isExpanded: boolean;
  label: string;
  onToggle: () => void;
}

/** Hover "+" that creates a child page of this note. */
export interface NoteListItemAddChild {
  label: string;
  onAdd: () => void;
}

export interface NoteListItemProps {
  noteId: string;
  title: string;
  icon?: string | null;
  iconColor?: string | null;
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
  /**
   * Chevron that shows or hides the note's child pages; on hover or keyboard
   * focus it takes the place of the note icon.
   */
  childToggle?: NoteListItemChildToggle;
  /** Shows a "+" on hover that adds a child page. */
  addChild?: NoteListItemAddChild;
  /** Quiet secondary text after the title (e.g. where a recent note lives). */
  hint?: string;
  /** Shows a small pin mark after the title (decorative; the menu says it). */
  isPinned?: boolean;
  /** Makes the row a drop target for reordering notes. */
  dropTarget?: NoteListItemDropTarget;
}

export function NoteListItem({
  noteId,
  title,
  icon,
  iconColor,
  tooltip,
  isSelected,
  menuLabel,
  menuEntries,
  onSelect,
  onSelectInNewTab,
  depth = 0,
  childToggle,
  addChild,
  hint,
  isPinned = false,
  dropTarget
}: NoteListItemProps) {
  function handleDragStart(event: DragEvent<HTMLDivElement>) {
    setNoteDragData(event.dataTransfer, noteId);
  }

  const style = { '--note-depth': depth } as CSSProperties;
  const classes = ['note-item'];
  if (isSelected) {
    classes.push('note-item--selected');
  }
  if (dropTarget?.placement) {
    classes.push(`note-item--drop-${dropTarget.placement}`);
  }

  return (
    <div
      className={classes.join(' ')}
      data-note-id={noteId}
      draggable
      style={style}
      onDragStart={handleDragStart}
      onDragOver={dropTarget?.onDragOver}
      onDragLeave={dropTarget?.onDragLeave}
      onDrop={dropTarget?.onDrop}
    >
      <span className="note-item__lead">
        <NoteIconGlyph
          icon={icon}
          color={iconColor}
          size={15}
          className="note-item__icon"
        />
        {childToggle ? (
          <NoteChildToggle
            isExpanded={childToggle.isExpanded}
            label={childToggle.label}
            onToggle={childToggle.onToggle}
          />
        ) : null}
      </span>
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
        {isPinned ? (
          <Icon name="pin" size={12} className="note-item__pin" />
        ) : null}
        {hint ? <span className="note-item__hint">{hint}</span> : null}
      </button>
      {addChild ? (
        <IconButton
          icon="plus"
          size="sm"
          label={addChild.label}
          className="note-item__add"
          onClick={addChild.onAdd}
        />
      ) : null}
      <MenuPopover
        triggerLabel={menuLabel}
        entries={menuEntries}
        triggerClassName="note-item__menu"
      />
    </div>
  );
}
