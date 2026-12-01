import { useRef, useState } from 'react';
import { MenuPopover } from '@/shared/ui/molecules/menu-popover';
import type { MenuEntry } from '@/shared/ui/molecules/menu-popover';
import {
  formatDisplayDate,
  localDate,
  parseIsoDate
} from '../../model/calendar-date';
import { databaseMessages } from '../../messages';
import { DatabaseDatePicker } from './database-date-picker';

export interface DatabaseDateCellProps {
  /** Stored value (`YYYY-MM-DD`), or `null` when empty. */
  value: string | null;
  /** Accessible name prefix, e.g. "Edit Due". */
  ariaLabel: string;
  onCommit: (value: string | null) => void;
  /** Locale for the shown date; the user's by default. */
  locale?: string;
}

/**
 * A date cell: the formatted date (blank when empty); a click opens the date
 * picker in a popover anchored to the cell. Escape or a click outside closes
 * it and focus returns to the cell.
 */
export function DatabaseDateCell({
  value,
  ariaLabel,
  onCommit,
  locale
}: DatabaseDateCellProps) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const date = parseIsoDate(value);
  const text = date ? formatDisplayDate(date, locale) : (value ?? '');
  const messages = databaseMessages.datePicker;

  const entries: MenuEntry[] = [
    {
      kind: 'custom',
      id: 'date-picker',
      render: close => (
        <DatabaseDatePicker
          value={value}
          today={localDate(new Date())}
          labels={messages}
          locale={locale}
          onCommit={onCommit}
          onDone={close}
        />
      )
    }
  ];

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="database-date-cell"
        aria-label={
          text === '' ? ariaLabel : messages.cellValue(ariaLabel, text)
        }
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
      >
        {text}
      </button>
      <MenuPopover
        triggerLabel={messages.dialog(ariaLabel)}
        role="dialog"
        entries={entries}
        panelClassName="database-date-popover"
        showTrigger={false}
        anchorRef={triggerRef}
        isOpen={isOpen}
        onOpenChange={setIsOpen}
      />
    </>
  );
}
