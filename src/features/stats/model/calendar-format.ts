import { dayIndexToUtcDate } from './calendar-day';

/**
 * Locale-aware labels for local day indexes. Day indexes already encode the
 * local calendar, so they are formatted in UTC to avoid a second shift.
 */
export function createCalendarDayFormatter(
  locale?: string
): (dayIndex: number) => string {
  const format = new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
  return dayIndex => format.format(dayIndexToUtcDate(dayIndex));
}

export function formatMonth(month: number, locale?: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    month: 'short'
  }).format(new Date(Date.UTC(2000, month, 1)));
}

/** Monday-first weekday names (`index` 0 = Monday). */
export function formatWeekday(
  index: number,
  style: 'short' | 'long',
  locale?: string
): string {
  // 2024-01-01 was a Monday.
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    weekday: style
  }).format(new Date(Date.UTC(2024, 0, 1 + index)));
}
