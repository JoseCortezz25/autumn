import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import { TextInput } from '@/shared/ui/atoms/text-input';
import {
  clampActiveIndex,
  flattenPaletteItems,
  moveActiveIndex
} from '../../model/palette-items';
import type { PaletteItem, PaletteSection } from '../../model/palette-items';
import { CommandPaletteOption } from '../atoms/command-palette-option';
import './command-palette.css';

export interface CommandPaletteLabels {
  dialog: string;
  search: string;
  placeholder: string;
  results: string;
  noResults: string;
}

export interface CommandPaletteProps {
  isOpen: boolean;
  query: string;
  /** Already filtered and ranked sections (see `buildPaletteSections`). */
  sections: ReadonlyArray<PaletteSection>;
  labels: CommandPaletteLabels;
  onQueryChange: (query: string) => void;
  onSelect: (item: PaletteItem) => void;
  onClose: () => void;
}

/**
 * Search box over a grouped listbox, on a native modal `<dialog>` (top
 * layer, inert page, Escape). The input keeps focus and follows the ARIA
 * combobox pattern; the element focused before opening gets focus back on
 * close (so the editor keeps its caret).
 *
 * It does not reuse the shared `Dialog` molecule: that one is a titled form
 * with a header, close button and footer actions, while the palette is a
 * bare search surface with its own keyboard model.
 */
export function CommandPalette({
  isOpen,
  query,
  sections,
  labels,
  onQueryChange,
  onSelect,
  onClose
}: CommandPaletteProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const listId = useId();
  const [activeIndex, setActiveIndex] = useState(0);
  const [wasOpen, setWasOpen] = useState(isOpen);

  // Every opening starts on the first row.
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      setActiveIndex(0);
    }
  }

  const items = flattenPaletteItems(sections);
  const active = clampActiveIndex(activeIndex, items.length);
  const optionId = (index: number) => `${listId}-option-${index}`;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (isOpen && !dialog.open) {
      returnFocusRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      dialog.showModal();
      inputRef.current?.focus();
    } else if (!isOpen && dialog.open) {
      dialog.close();
      const target = returnFocusRef.current;
      returnFocusRef.current = null;
      if (target?.isConnected && document.activeElement !== target) {
        target.focus({ preventScroll: true });
      }
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || active < 0) {
      return;
    }
    if (active === 0) {
      // Show the first section label too.
      listRef.current?.scrollTo({ top: 0 });
      return;
    }
    document
      .getElementById(`${listId}-option-${active}`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active, isOpen, listId]);

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) {
      return;
    }
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault();
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        setActiveIndex(moveActiveIndex(active, delta, items.length));
        break;
      }
      case 'PageDown':
      case 'PageUp': {
        event.preventDefault();
        const last = items.length - 1;
        setActiveIndex(event.key === 'PageDown' ? last : 0);
        break;
      }
      case 'Enter': {
        event.preventDefault();
        const item = items[active];
        if (item) {
          onSelect(item);
        }
        break;
      }
      case 'Tab':
        // The input is the only focus stop; Tab never leaves the palette.
        event.preventDefault();
        break;
      default:
        break;
    }
  }

  let rowIndex = -1;

  return (
    <dialog
      ref={dialogRef}
      className="command-palette"
      aria-label={labels.dialog}
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
      onClick={event => {
        if (event.target === dialogRef.current) {
          onClose();
        }
      }}
    >
      <div className="command-palette__panel">
        <div className="command-palette__search">
          <Icon
            name="search"
            size={16}
            className="command-palette__search-icon"
          />
          <TextInput
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label={labels.search}
            aria-expanded={items.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? optionId(active) : undefined}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder={labels.placeholder}
            value={query}
            className="command-palette__input"
            onChange={event => {
              setActiveIndex(0);
              onQueryChange(event.target.value);
            }}
            onKeyDown={handleKeyDown}
          />
        </div>
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={labels.results}
          className="command-palette__list"
        >
          {sections.map(section => {
            const headingId = `${listId}-${section.id}`;
            return (
              <div
                key={section.id}
                role="group"
                aria-labelledby={headingId}
                className="command-palette__section"
              >
                <div id={headingId} className="command-palette__section-label">
                  {section.label}
                </div>
                {section.items.map(item => {
                  rowIndex += 1;
                  const index = rowIndex;
                  return (
                    <CommandPaletteOption
                      key={item.key}
                      id={optionId(index)}
                      label={item.label}
                      icon={item.icon}
                      isNote={item.kind === 'note'}
                      noteIcon={item.noteIcon}
                      noteIconColor={item.noteIconColor}
                      hint={item.hint}
                      trailing={item.trailing}
                      isShortcut={item.isShortcut}
                      isActive={index === active}
                      onActivate={() => setActiveIndex(index)}
                      onSelect={() => onSelect(item)}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
        {items.length === 0 ? (
          <p className="command-palette__empty" role="status">
            {labels.noResults}
          </p>
        ) : null}
      </div>
    </dialog>
  );
}
