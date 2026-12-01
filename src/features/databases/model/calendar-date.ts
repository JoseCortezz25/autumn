/**
 * Calendar dates of date cells. A date value is stored as `YYYY-MM-DD` (a
 * real calendar date, no time or time zone); these helpers read, write and
 * lay it out on a month grid. Pure: no DOM, no clock (callers pass "today").
 */

export interface CalendarDate {
  year: number;
  /** 1–12. */
  month: number;
  /** 1–31. */
  day: number;
}

export interface CalendarMonth {
  year: number;
  /** 1–12. */
  month: number;
}

export interface CalendarDay {
  date: CalendarDate;
  /** `YYYY-MM-DD`, the stored form (also a stable key). */
  iso: string;
  /** False for the leading and trailing days of the adjacent months. */
  isInMonth: boolean;
}

/** A month grid always has six weeks, so its height never changes. */
export const CALENDAR_WEEKS = 6;
export const DAYS_PER_WEEK = 7;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** What a person may type: `2025-8-4`, `2025/08/04`, with spaces around. */
const TYPED_DATE = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/;

function utc(date: CalendarDate): Date {
  return new Date(Date.UTC(date.year, date.month - 1, date.day));
}

function fromUtc(value: Date): CalendarDate {
  return {
    year: value.getUTCFullYear(),
    month: value.getUTCMonth() + 1,
    day: value.getUTCDate()
  };
}

function validDate(
  year: number,
  month: number,
  day: number
): CalendarDate | null {
  if (year < 1 || month < 1 || month > 12 || day < 1) {
    return null;
  }
  const candidate = { year, month, day };
  const roundTrip = fromUtc(utc(candidate));
  return roundTrip.year === year &&
    roundTrip.month === month &&
    roundTrip.day === day
    ? candidate
    : null;
}

function pad(value: number, length: number): string {
  return String(value).padStart(length, '0');
}

/** `YYYY-MM-DD` of a date (the stored form). */
export function formatIsoDate(date: CalendarDate): string {
  return `${pad(date.year, 4)}-${pad(date.month, 2)}-${pad(date.day, 2)}`;
}

/** A stored value (`YYYY-MM-DD`, a real date), or `null`. */
export function parseIsoDate(value: unknown): CalendarDate | null {
  if (typeof value !== 'string') {
    return null;
  }
  const match = ISO_DATE.exec(value);
  return match
    ? validDate(Number(match[1]), Number(match[2]), Number(match[3]))
    : null;
}

/**
 * Text typed in the date field: `YYYY-MM-DD`, also with one-digit month or
 * day and `/` or `.` separators. `null` when it is not a real date.
 */
export function parseTypedDate(text: string): CalendarDate | null {
  const match = TYPED_DATE.exec(text.trim());
  return match
    ? validDate(Number(match[1]), Number(match[2]), Number(match[3]))
    : null;
}

export function isSameDate(
  left: CalendarDate | null,
  right: CalendarDate | null
): boolean {
  return (
    left !== null &&
    right !== null &&
    left.year === right.year &&
    left.month === right.month &&
    left.day === right.day
  );
}

/** The local calendar date of `now` (what "today" means to the user). */
export function localDate(now: Date): CalendarDate {
  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate()
  };
}

export function addDays(date: CalendarDate, days: number): CalendarDate {
  const next = utc(date);
  next.setUTCDate(next.getUTCDate() + days);
  return fromUtc(next);
}

export function addMonths(month: CalendarMonth, delta: number): CalendarMonth {
  const index = month.year * 12 + (month.month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** `date` moved by whole months; the day is kept or capped (Jan 31 → Feb 28). */
export function addMonthsToDate(
  date: CalendarDate,
  delta: number
): CalendarDate {
  const target = addMonths(date, delta);
  const lastDay = fromUtc(new Date(Date.UTC(target.year, target.month, 0))).day;
  return { ...target, day: Math.min(date.day, lastDay) };
}

export function isInMonth(date: CalendarDate, month: CalendarMonth): boolean {
  return date.year === month.year && date.month === month.month;
}

/** 0 for Monday … 6 for Sunday. */
function mondayIndex(date: CalendarDate): number {
  return (utc(date).getUTCDay() + 6) % 7;
}

/**
 * The 42 days shown for `month`: weeks start on Monday, the first week holds
 * the 1st, and the leading and trailing days come from the adjacent months.
 */
export function monthGrid(month: CalendarMonth): CalendarDay[] {
  const first = { year: month.year, month: month.month, day: 1 };
  const start = addDays(first, -mondayIndex(first));
  return Array.from({ length: CALENDAR_WEEKS * DAYS_PER_WEEK }, (_, index) => {
    const date = addDays(start, index);
    return {
      date,
      iso: formatIsoDate(date),
      isInMonth: isInMonth(date, month)
    };
  });
}

/** "Aug 2025" in the user's locale. */
export function formatMonthLabel(
  month: CalendarMonth,
  locale?: string
): string {
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(utc({ ...month, day: 1 }));
}

/** "Aug 14, 2025": how a date cell shows its value. */
export function formatDisplayDate(date: CalendarDate, locale?: string): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeZone: 'UTC'
  }).format(utc(date));
}

/** "Thursday, August 14, 2025": the accessible name of a day. */
export function formatLongDate(date: CalendarDate, locale?: string): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'full',
    timeZone: 'UTC'
  }).format(utc(date));
}

export interface WeekdayLabel {
  /** Two letters, e.g. "Mo". */
  short: string;
  /** Full name, e.g. "Monday". */
  long: string;
}

/** Monday to Sunday, in the user's locale. */
export function weekdayLabels(locale?: string): WeekdayLabel[] {
  const short = new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    timeZone: 'UTC'
  });
  const long = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    timeZone: 'UTC'
  });
  // 2024-01-01 was a Monday.
  return Array.from({ length: DAYS_PER_WEEK }, (_, index) => {
    const date = utc({ year: 2024, month: 1, day: 1 + index });
    return {
      short: Array.from(short.format(date)).slice(0, 2).join(''),
      long: long.format(date)
    };
  });
}
