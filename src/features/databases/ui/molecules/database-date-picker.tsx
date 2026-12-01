import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Button } from '@/shared/ui/atoms/button';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { DatabaseCalendarDay } from '../atoms/database-calendar-day';
import {
  DAYS_PER_WEEK,
  addDays,
  addMonths,
  addMonthsToDate,
  formatIsoDate,
  formatLongDate,
  formatMonthLabel,
  isInMonth,
  isSameDate,
  monthGrid,
  parseIsoDate,
  parseTypedDate,
  weekdayLabels
} from '../../model/calendar-date';
import type { CalendarDate, CalendarMonth } from '../../model/calendar-date';
import './database-date-picker.css';

export interface DatabaseDatePickerLabels {
  input: string;
  inputPlaceholder: string;
  today: string;
  previousMonth: string;
  nextMonth: string;
  clear: string;
}

export interface DatabaseDatePickerProps {
  /** Stored value (`YYYY-MM-DD`) or `null` when the cell is empty. */
  value: string | null;
  /** The user's current local date (marked in the grid). */
  today: CalendarDate;
  labels: DatabaseDatePickerLabels;
  /** A new value (`YYYY-MM-DD`) or `null` to clear it. */
  onCommit: (value: string | null) => void;
  /** The pick is complete: the parent closes the picker. */
  onDone: () => void;
  /** Locale for month and weekday names; the user's by default. */
  locale?: string;
}

/** Keys that move the focused day, and by how many days. */
const DAY_STEPS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -DAYS_PER_WEEK,
  ArrowDown: DAYS_PER_WEEK
};

function chunk<T>(items: ReadonlyArray<T>, size: number): T[][] {
  const rows: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    rows.push(items.slice(index, index + size));
  }
  return rows;
}

/**
 * Notion-like date picker: a text field with the value (typed dates are read
 * on Enter or blur), the month with "Today" and previous/next buttons, a
 * Monday-first grid of six weeks, and "Clear". Arrow keys move the focused
 * day (PageUp/PageDown by month, Home/End to the week's ends); Enter or a
 * click picks it.
 */
export function DatabaseDatePicker({
  value,
  today,
  labels,
  onCommit,
  onDone,
  locale
}: DatabaseDatePickerProps) {
  const selected = parseIsoDate(value);
  const initialDate = selected ?? today;
  const [visibleMonth, setVisibleMonth] = useState<CalendarMonth>({
    year: initialDate.year,
    month: initialDate.month
  });
  const [focusedDate, setFocusedDate] = useState<CalendarDate>(initialDate);
  const [draft, setDraft] = useState(value ?? '');
  const isDraftCancelledRef = useRef(false);
  /** Set by keyboard moves: focus follows the focused day once rendered. */
  const shouldFocusDayRef = useRef(false);
  const dayRefs = useRef(new Map<string, HTMLButtonElement>());
  const monthLabelId = useId();

  const days = monthGrid(visibleMonth);
  const weekdays = weekdayLabels(locale);
  const focusTarget = isInMonth(focusedDate, visibleMonth)
    ? focusedDate
    : { ...visibleMonth, day: 1 };
  const focusTargetIso = formatIsoDate(focusTarget);

  // After every render that a keyboard move (or Today) asked for.
  useLayoutEffect(() => {
    if (!shouldFocusDayRef.current) {
      return;
    }
    shouldFocusDayRef.current = false;
    dayRefs.current.get(focusTargetIso)?.focus();
  });

  function moveFocus(date: CalendarDate) {
    setFocusedDate(date);
    if (isInMonth(date, visibleMonth)) {
      dayRefs.current.get(formatIsoDate(date))?.focus();
      return;
    }
    shouldFocusDayRef.current = true;
    setVisibleMonth({ year: date.year, month: date.month });
  }

  function pick(date: CalendarDate) {
    onCommit(formatIsoDate(date));
    onDone();
  }

  /** Reads the typed text: a real date is committed, anything else restored. */
  function commitDraft(): boolean {
    const text = draft.trim();
    if (text === (value ?? '')) {
      return true;
    }
    if (text === '') {
      if (value !== null) {
        onCommit(null);
      }
      return true;
    }
    const typed = parseTypedDate(text);
    if (!typed) {
      setDraft(value ?? '');
      return false;
    }
    const iso = formatIsoDate(typed);
    setDraft(iso);
    setVisibleMonth({ year: typed.year, month: typed.month });
    setFocusedDate(typed);
    if (iso !== value) {
      onCommit(iso);
    }
    return true;
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (commitDraft()) {
        // Closing moves focus out of the field: that blur must not commit again.
        isDraftCancelledRef.current = true;
        onDone();
      }
    } else if (event.key === 'Escape') {
      // The popover closes on Escape; the typed text is dropped.
      isDraftCancelledRef.current = true;
    }
  }

  function handleInputBlur() {
    if (isDraftCancelledRef.current) {
      isDraftCancelledRef.current = false;
      return;
    }
    commitDraft();
  }

  function handleGridKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      pick(focusTarget);
      return;
    }
    const step = DAY_STEPS[event.key];
    let next: CalendarDate | null = null;
    if (step !== undefined) {
      next = addDays(focusTarget, step);
    } else if (event.key === 'PageUp') {
      next = addMonthsToDate(focusTarget, -1);
    } else if (event.key === 'PageDown') {
      next = addMonthsToDate(focusTarget, 1);
    } else if (event.key === 'Home' || event.key === 'End') {
      const weekday = days.findIndex(day => isSameDate(day.date, focusTarget));
      const offset = weekday === -1 ? 0 : weekday % DAYS_PER_WEEK;
      next = addDays(
        focusTarget,
        event.key === 'Home' ? -offset : DAYS_PER_WEEK - 1 - offset
      );
    }
    if (next === null) {
      return;
    }
    event.preventDefault();
    moveFocus(next);
  }

  /**
   * Tab cycles inside the picker (the hosting popover would close on Tab);
   * Escape still reaches the popover, which closes it.
   */
  function handleRootKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Tab') {
      return;
    }
    event.stopPropagation();
    const focusables = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        'input, button:not(:disabled)'
      )
    ).filter(element => element.tabIndex >= 0);
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!first || !last) {
      return;
    }
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div className="database-date-picker" onKeyDown={handleRootKeyDown}>
      <input
        className="database-date-picker__input"
        type="text"
        aria-label={labels.input}
        placeholder={labels.inputPlaceholder}
        value={draft}
        onChange={event => setDraft(event.target.value)}
        onKeyDown={handleInputKeyDown}
        onBlur={handleInputBlur}
      />
      <div className="database-date-picker__header">
        <span
          id={monthLabelId}
          className="database-date-picker__month"
          aria-live="polite"
        >
          {formatMonthLabel(visibleMonth, locale)}
        </span>
        <Button variant="ghost" size="sm" onClick={() => moveFocus(today)}>
          {labels.today}
        </Button>
        <IconButton
          icon="chevronLeft"
          size="sm"
          label={labels.previousMonth}
          onClick={() => setVisibleMonth(addMonths(visibleMonth, -1))}
        />
        <IconButton
          icon="chevronRight"
          size="sm"
          label={labels.nextMonth}
          onClick={() => setVisibleMonth(addMonths(visibleMonth, 1))}
        />
      </div>
      <div
        role="grid"
        aria-labelledby={monthLabelId}
        className="database-date-picker__grid"
        onKeyDown={handleGridKeyDown}
      >
        <div role="row" className="database-date-picker__week">
          {weekdays.map(weekday => (
            <span
              key={weekday.long}
              role="columnheader"
              aria-label={weekday.long}
              className="database-date-picker__weekday"
            >
              {weekday.short}
            </span>
          ))}
        </div>
        {chunk(days, DAYS_PER_WEEK).map(week => (
          <div
            key={week[0]?.iso}
            role="row"
            className="database-date-picker__week"
          >
            {week.map(day => (
              <DatabaseCalendarDay
                key={day.iso}
                ref={element => {
                  if (element) {
                    dayRefs.current.set(day.iso, element);
                  } else {
                    dayRefs.current.delete(day.iso);
                  }
                }}
                day={day.date.day}
                label={formatLongDate(day.date, locale)}
                isSelected={isSameDate(day.date, selected)}
                isToday={isSameDate(day.date, today)}
                isOutsideMonth={!day.isInMonth}
                isFocusTarget={day.iso === focusTargetIso}
                onSelect={() => pick(day.date)}
                onFocus={() => setFocusedDate(day.date)}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="database-date-picker__footer">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            if (value !== null) {
              onCommit(null);
            }
            onDone();
          }}
        >
          {labels.clear}
        </Button>
      </div>
    </div>
  );
}
