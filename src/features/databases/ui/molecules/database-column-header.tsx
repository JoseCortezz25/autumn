import { DatabaseTextField } from '../atoms/database-text-field';
import { MenuPopover } from '@/shared/ui/molecules/menu-popover';
import type { MenuEntry } from '@/shared/ui/molecules/menu-popover';

export interface DatabaseColumnHeaderProps {
  name: string;
  typeLabel: string;
  ariaLabel: string;
  menuLabel: string;
  menuEntries: ReadonlyArray<MenuEntry>;
  onRename: (name: string) => void;
}

/** Column name (renamed inline) with a menu for type, options, order and delete. */
export function DatabaseColumnHeader({
  name,
  typeLabel,
  ariaLabel,
  menuLabel,
  menuEntries,
  onRename
}: DatabaseColumnHeaderProps) {
  return (
    <div className="database-column-header">
      <DatabaseTextField
        className="database-column-header__name"
        value={name}
        ariaLabel={ariaLabel}
        maxLength={80}
        onCommit={text => {
          if (text.trim() !== '') {
            onRename(text.trim());
          }
        }}
      />
      <span className="database-column-header__type">{typeLabel}</span>
      <MenuPopover triggerLabel={menuLabel} entries={menuEntries} />
    </div>
  );
}
