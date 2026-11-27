import type { MouseEvent, Ref } from 'react';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import './block-handle.css';

export interface BlockHandleLabels {
  /** Accessible name of "+". */
  add: string;
  /** Tooltip of "+". */
  addTitle: string;
  /** Accessible name of ⋮⋮. */
  handle: string;
  /** Tooltip of ⋮⋮. */
  handleTitle: string;
}

export interface BlockHandleProps {
  labels: BlockHandleLabels;
  isMenuOpen: boolean;
  /** `aria-keyshortcuts` of ⋮⋮: the key that opens its menu from the text. */
  menuShortcut: string;
  /** The handle's box (the block menu is placed under it). */
  ref?: Ref<HTMLDivElement>;
  /** "+": `isAbove` when Option/Alt was held. */
  onAdd: (isAbove: boolean) => void;
  /** A press on ⋮⋮ (a drag starts when the pointer moves). */
  onHandlePointerDown: (event: PointerEvent) => void;
  onHandleClick: () => void;
  /** Right click on ⋮⋮: opens the menu. */
  onHandleContextMenu: () => void;
}

/** Keeps the focus (and the caret) in the editor when a button is pressed. */
function keepFocus(event: MouseEvent) {
  event.preventDefault();
}

/**
 * "+" and ⋮⋮ at the left of a block (Notion's block handle). Neither is a
 * Tab stop nor takes focus: the editor keeps it while they are used.
 */
export function BlockHandle({
  labels,
  isMenuOpen,
  menuShortcut,
  ref,
  onAdd,
  onHandlePointerDown,
  onHandleClick,
  onHandleContextMenu
}: BlockHandleProps) {
  return (
    <div ref={ref} className="block-handle">
      <IconButton
        icon="plus"
        size="md"
        label={labels.add}
        title={labels.addTitle}
        tabIndex={-1}
        className="block-handle__button"
        onMouseDown={keepFocus}
        onClick={event => onAdd(event.altKey)}
      />
      <IconButton
        icon="grip"
        size="md"
        label={labels.handle}
        title={labels.handleTitle}
        tabIndex={-1}
        className="block-handle__button block-handle__grip"
        aria-haspopup="menu"
        aria-expanded={isMenuOpen}
        aria-keyshortcuts={menuShortcut}
        onMouseDown={keepFocus}
        onPointerDown={event => onHandlePointerDown(event.nativeEvent)}
        onClick={onHandleClick}
        onContextMenu={event => {
          event.preventDefault();
          onHandleContextMenu();
        }}
      />
    </div>
  );
}
