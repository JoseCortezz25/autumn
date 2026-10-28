import { Icon } from '@/shared/ui/atoms/icon';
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
  onToggle: () => void;
}

export function SectionHeader({
  title,
  countLabel,
  isCollapsed,
  toggleLabel,
  menuLabel,
  menuEntries,
  onToggle
}: SectionHeaderProps) {
  return (
    <div className="section-header">
      <button
        type="button"
        className="section-header__toggle"
        aria-expanded={!isCollapsed}
        aria-label={toggleLabel}
        onClick={onToggle}
      >
        <Icon
          name="chevronRight"
          size={12}
          className={
            isCollapsed
              ? 'section-header__chevron'
              : 'section-header__chevron section-header__chevron--open'
          }
        />
        <span className="section-header__title">{title}</span>
        <span className="section-header__count">{countLabel}</span>
      </button>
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
