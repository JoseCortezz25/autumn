import { useRef } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import { MenuPopover } from '@/shared/ui/molecules/menu-popover';
import type { MenuEntry } from '@/shared/ui/molecules/menu-popover';
import { ColumnTypeIcon } from '../atoms/column-type-icon';
import './database-column-header.css';

export interface DatabaseColumnHeaderProps {
  name: string;
  /** Column type wire string (`title` for the title column). */
  type: string;
  typeLabel: string;
  /** Accessible name of the header button (it opens the property menu). */
  menuLabel: string;
  menuEntries: ReadonlyArray<MenuEntry>;
  isMenuOpen: boolean;
  onMenuOpenChange: (isOpen: boolean) => void;
  /** Shown as an arrow when the table is sorted by this column. */
  sortDirection: 'ascending' | 'descending' | null;
}

/**
 * Column header (type icon + name + sort arrow). Click, Enter, Space, right
 * click, or the context-menu key / Shift+F10 opens the property menu below it.
 */
export function DatabaseColumnHeader({
  name,
  type,
  typeLabel,
  menuLabel,
  menuEntries,
  isMenuOpen,
  onMenuOpenChange,
  sortDirection
}: DatabaseColumnHeaderProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);

  function handleContextMenu(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    onMenuOpenChange(true);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const isContextMenuKey =
      event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey);
    if (isContextMenuKey) {
      event.preventDefault();
      onMenuOpenChange(true);
    }
  }

  return (
    <div className="database-column-header">
      <button
        ref={buttonRef}
        type="button"
        className="database-column-header__button"
        aria-label={menuLabel}
        aria-haspopup="menu"
        aria-expanded={isMenuOpen}
        onClick={() => onMenuOpenChange(!isMenuOpen)}
        onContextMenu={handleContextMenu}
        onKeyDown={handleKeyDown}
      >
        <span className="database-column-header__type" title={typeLabel}>
          <ColumnTypeIcon type={type} />
        </span>
        <span className="database-column-header__name">{name}</span>
        {sortDirection ? (
          <Icon
            name={sortDirection === 'ascending' ? 'arrowUp' : 'arrowDown'}
            size={12}
            className="database-column-header__sort"
            aria-hidden="true"
          />
        ) : null}
      </button>
      <MenuPopover
        triggerLabel={menuLabel}
        entries={menuEntries}
        showTrigger={false}
        anchorRef={buttonRef}
        isOpen={isMenuOpen}
        onOpenChange={onMenuOpenChange}
      />
    </div>
  );
}
