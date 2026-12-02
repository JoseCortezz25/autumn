import type {
  KeyboardEvent,
  MouseEvent,
  PointerEvent,
  RefCallback
} from 'react';
import { Icon } from '@/shared/ui/atoms/icon';

export interface DatabaseRowGutterLabels {
  add: string;
  /** Tooltip of "+" (click / Option-click). */
  addHint: string;
  handle: string;
  /** Tooltip of the handle. */
  handleHint: string;
}

export interface DatabaseRowGutterProps {
  labels: DatabaseRowGutterLabels;
  isMenuOpen: boolean;
  handleRef?: RefCallback<HTMLButtonElement>;
  /** `isAbove`: Alt/Option was held (add above instead of below). */
  onAdd: (isAbove: boolean) => void;
  onHandleClick: () => void;
  onHandlePointerDown: (event: PointerEvent<HTMLButtonElement>) => void;
  onHandleKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
}

/**
 * The controls left of a row, like Notion's: "+" adds a page below (above
 * with Option) and the "⋮⋮" handle opens the row menu or drags the row. The
 * parent places it outside the column grid.
 */
export function DatabaseRowGutter({
  labels,
  isMenuOpen,
  handleRef,
  onAdd,
  onHandleClick,
  onHandlePointerDown,
  onHandleKeyDown
}: DatabaseRowGutterProps) {
  return (
    <span className="database-row-gutter">
      <button
        type="button"
        className="database-row-gutter__button"
        aria-label={labels.add}
        title={labels.addHint}
        onClick={(event: MouseEvent<HTMLButtonElement>) => onAdd(event.altKey)}
      >
        <Icon name="plus" size={14} />
      </button>
      <button
        ref={handleRef}
        type="button"
        className="database-row-gutter__button database-row-gutter__handle"
        aria-label={labels.handle}
        aria-haspopup="menu"
        aria-expanded={isMenuOpen}
        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
        title={labels.handleHint}
        onClick={onHandleClick}
        onPointerDown={onHandlePointerDown}
        onKeyDown={onHandleKeyDown}
      >
        <Icon name="grip" size={14} />
      </button>
    </span>
  );
}
