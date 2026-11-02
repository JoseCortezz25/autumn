import { useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import { MenuPopover } from '@/shared/ui/molecules/menu-popover';
import type { MenuEntry } from '@/shared/ui/molecules/menu-popover';
import './database-column-header.css';

export interface DatabaseColumnHeaderProps {
  name: string;
  typeIcon: IconName;
  typeLabel: string;
  menuLabel: string;
  menuEntries: ReadonlyArray<MenuEntry>;
}

/**
 * Static column header (type icon + name). Right click, or the context-menu
 * key / Shift+F10 while focused, opens the column menu anchored to the header.
 */
export function DatabaseColumnHeader({
  name,
  typeIcon,
  typeLabel,
  menuLabel,
  menuEntries
}: DatabaseColumnHeaderProps) {
  const headerRef = useRef<HTMLDivElement>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  function handleContextMenu(event: MouseEvent<HTMLDivElement>) {
    // The menu is portaled but still bubbles through React; leave its own right clicks alone.
    if (event.target instanceof Element && event.target.closest('.ui-menu')) {
      return;
    }
    event.preventDefault();
    setIsMenuOpen(true);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const isContextMenuKey =
      event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey);
    if (!isContextMenuKey || event.target !== event.currentTarget) {
      return;
    }
    event.preventDefault();
    setIsMenuOpen(true);
  }

  return (
    <div
      ref={headerRef}
      className="database-column-header"
      role="button"
      tabIndex={0}
      aria-label={menuLabel}
      aria-haspopup="menu"
      aria-expanded={isMenuOpen}
      onContextMenu={handleContextMenu}
      onKeyDown={handleKeyDown}
    >
      <span className="database-column-header__type" title={typeLabel}>
        <Icon name={typeIcon} size={14} />
        <span className="database-column-header__sr-only">{typeLabel}</span>
      </span>
      <span className="database-column-header__name">{name}</span>
      <MenuPopover
        triggerLabel={menuLabel}
        entries={menuEntries}
        showTrigger={false}
        anchorRef={headerRef}
        isOpen={isMenuOpen}
        onOpenChange={setIsMenuOpen}
      />
    </div>
  );
}
