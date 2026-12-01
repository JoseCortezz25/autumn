import type { Ref } from 'react';

export interface DatabaseCalendarDayProps {
  /** Day of the month shown in the cell. */
  day: number;
  /** Accessible name, e.g. "Thursday, August 14, 2025". */
  label: string;
  isSelected: boolean;
  isToday: boolean;
  /** A leading or trailing day of an adjacent month (muted). */
  isOutsideMonth: boolean;
  /** The one day of the grid reachable with Tab (roving focus). */
  isFocusTarget: boolean;
  onSelect: () => void;
  onFocus: () => void;
  ref?: Ref<HTMLButtonElement>;
}

/** One day of the calendar grid (a `gridcell` button). */
export function DatabaseCalendarDay({
  day,
  label,
  isSelected,
  isToday,
  isOutsideMonth,
  isFocusTarget,
  onSelect,
  onFocus,
  ref
}: DatabaseCalendarDayProps) {
  const classes = ['database-calendar-day'];
  if (isSelected) {
    classes.push('database-calendar-day--selected');
  }
  if (isToday) {
    classes.push('database-calendar-day--today');
  }
  if (isOutsideMonth) {
    classes.push('database-calendar-day--outside');
  }
  return (
    <button
      ref={ref}
      type="button"
      role="gridcell"
      className={classes.join(' ')}
      aria-label={label}
      aria-selected={isSelected}
      aria-current={isToday ? 'date' : undefined}
      tabIndex={isFocusTarget ? 0 : -1}
      onClick={onSelect}
      onFocus={onFocus}
    >
      {day}
    </button>
  );
}
