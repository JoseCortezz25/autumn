/**
 * Local calendar days as integers ("day indexes": whole days since
 * 1970-01-01 in the viewer's zone). Bucketing uses one UTC offset, the same
 * one sent to `get_note_stats`, so the frontend's "today" always matches the
 * days Rust aggregated. Notes created in the other half of a DST year can
 * land one hour off; that is accepted for a calendar overview.
 */

export const MS_PER_DAY = 86_400_000;
export const DAYS_PER_WEEK = 7;

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Minutes east of UTC at `date` (`Date#getTimezoneOffset` is west-positive). */
export function timezoneOffsetMinutes(date: Date): number {
  const offset = -date.getTimezoneOffset();
  // Avoid `-0` leaking into IPC payloads and equality checks.
  return offset === 0 ? 0 : offset;
}

/** Local day index of a Unix-ms timestamp under a fixed offset. */
export function dayIndexFromMs(
  timestampMs: number,
  offsetMinutes: number
): number {
  return Math.floor((timestampMs + offsetMinutes * 60_000) / MS_PER_DAY);
}

/** Parses a `YYYY-MM-DD` key (as returned by Rust); `null` when malformed. */
export function dayIndexFromKey(key: string): number | null {
  const match = DAY_KEY.exec(key);
  if (!match) {
    return null;
  }
  const [year, month, day] = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3])
  ];
  const ms = Date.UTC(year, month - 1, day);
  const date = new Date(ms);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return ms / MS_PER_DAY;
}

/** `Date` whose UTC fields are the local calendar fields of `dayIndex`. */
export function dayIndexToUtcDate(dayIndex: number): Date {
  return new Date(dayIndex * MS_PER_DAY);
}

export function dayKeyFromIndex(dayIndex: number): string {
  return dayIndexToUtcDate(dayIndex).toISOString().slice(0, 10);
}

/** Monday-first weekday (ISO 8601): Monday = 0 … Sunday = 6. */
export function mondayFirstWeekday(dayIndex: number): number {
  // 1970-01-01 (index 0) was a Thursday, which is 3 in a Monday-first week.
  return (((dayIndex + 3) % DAYS_PER_WEEK) + DAYS_PER_WEEK) % DAYS_PER_WEEK;
}
