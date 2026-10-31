import { Icon } from '@/shared/ui/atoms/icon';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { MenuPopover } from '@/shared/ui/molecules/menu-popover';
import type { MenuEntry } from '@/shared/ui/molecules/menu-popover';
import './section-header.css';

export interface SectionHeaderProps {
  title: string;
  countLabel: string;
  isCollapsed: boolean;
  toggleLabel: string;
  menuLabel?: string;
  menuEntries?: ReadonlyArray<MenuEntry>;
  /** Accessible name of the "+" (new note in this section) button. */
  addLabel?: string;
  onAdd?: () => void;
  onToggle: () => void;
}

export function SectionHeader({
  title,
  countLabel,
  isCollapsed,
  toggleLabel,
  menuLabel,
  menuEntries,
  addLabel,
  onAdd,
  onToggle
}: SectionHeaderProps) {
  return (
    <div
      className={
        isCollapsed
          ? 'section-header section-header--collapsed'
          : 'section-header'
      }
    >
      <button
        type="button"
        className="section-header__toggle"
        aria-expanded={!isCollapsed}
        aria-label={toggleLabel}
        onClick={onToggle}
      >
        <span className="section-header__title">{title}</span>
        <Icon
          name="chevronRight"
          size={12}
          className={
            isCollapsed
              ? 'section-header__chevron'
              : 'section-header__chevron section-header__chevron--open'
          }
        />
        <span className="section-header__count">{countLabel}</span>
      </button>
      {addLabel && onAdd ? (
        <IconButton
          icon="plus"
          size="sm"
          label={addLabel}
          className="section-header__add"
          onClick={onAdd}
        />
      ) : null}
      {menuLabel && menuEntries ? (
        <MenuPopover
          triggerLabel={menuLabel}
          entries={menuEntries}
          triggerClassName="section-header__menu"
        />
      ) : null}
    </div>
  );
}
