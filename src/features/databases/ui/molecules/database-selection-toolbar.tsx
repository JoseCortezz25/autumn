import { IconButton } from '@/shared/ui/atoms/icon-button';
import { MenuPopover } from '@/shared/ui/molecules/menu-popover';
import type { MenuEntry } from '@/shared/ui/molecules/menu-popover';

export interface DatabaseSelectionToolbarLabels {
  count: string;
  delete: string;
  more: string;
}

export interface DatabaseSelectionToolbarProps {
  labels: DatabaseSelectionToolbarLabels;
  /** Bulk actions of the "⋯" menu (Duplicate, Move to, Unlink). */
  entries: ReadonlyArray<MenuEntry>;
  onDelete: () => void;
}

/** Notion's "N selected" bar: the count, delete, and a menu of bulk actions. */
export function DatabaseSelectionToolbar({
  labels,
  entries,
  onDelete
}: DatabaseSelectionToolbarProps) {
  return (
    <div
      role="toolbar"
      aria-label={labels.count}
      className="database-selection-toolbar"
    >
      <span className="database-selection-toolbar__count" aria-live="polite">
        {labels.count}
      </span>
      <IconButton
        icon="trash"
        size="sm"
        label={labels.delete}
        className="database-selection-toolbar__button"
        onClick={onDelete}
      />
      <MenuPopover
        triggerLabel={labels.more}
        entries={entries}
        triggerClassName="database-selection-toolbar__button"
      />
    </div>
  );
}
