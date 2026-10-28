import { describe, expect, it } from 'vitest';
import {
  dayIndexFromKey,
  dayIndexFromMs,
  dayKeyFromIndex,
  mondayFirstWeekday,
  timezoneOffsetMinutes
} from './calendar-day';

// 2026-10-12T23:30:00Z
const LATE_UTC = Date.UTC(2026, 9, 12, 23, 30);

describe('calendar days', () => {
  it('buckets a timestamp into the local day of the given offset', () => {
    const utcDay = dayIndexFromMs(LATE_UTC, 0);
    expect(dayKeyFromIndex(utcDay)).toBe('2026-10-12');
    // UTC+01:00 is already past midnight; UTC-05:00 is still the 12th.
    expect(dayKeyFromIndex(dayIndexFromMs(LATE_UTC, 60))).toBe('2026-10-13');
    expect(dayKeyFromIndex(dayIndexFromMs(LATE_UTC, -300))).toBe('2026-10-12');
    // Half-hour zones round the same way (UTC+05:30).
    expect(dayKeyFromIndex(dayIndexFromMs(LATE_UTC, 330))).toBe('2026-10-13');
  });

  it('matches the offset-shifted keys Rust returns', () => {
    for (const offset of [-720, -300, 0, 330, 840]) {
      const index = dayIndexFromMs(LATE_UTC, offset);
      expect(dayIndexFromKey(dayKeyFromIndex(index))).toBe(index);
    }
  });

  it('rejects malformed or impossible day keys', () => {
    expect(dayIndexFromKey('2026-02-30')).toBeNull();
    expect(dayIndexFromKey('2026-1-01')).toBeNull();
    expect(dayIndexFromKey('')).toBeNull();
    expect(dayIndexFromKey('1970-01-01')).toBe(0);
  });

  it('numbers weekdays Monday-first', () => {
    expect(mondayFirstWeekday(0)).toBe(3); // 1970-01-01, Thursday
    expect(mondayFirstWeekday(dayIndexFromKey('2026-10-12') ?? 0)).toBe(0);
    expect(mondayFirstWeekday(dayIndexFromKey('2026-10-18') ?? 0)).toBe(6);
    expect(mondayFirstWeekday(-1)).toBe(2); // 1969-12-31, Wednesday
  });

  it('flips the sign of getTimezoneOffset and never yields -0', () => {
    const date = (minutesWest: number) =>
      ({ getTimezoneOffset: () => minutesWest }) as Date;
    expect(timezoneOffsetMinutes(date(300))).toBe(-300);
    expect(timezoneOffsetMinutes(date(-330))).toBe(330);
    expect(Object.is(timezoneOffsetMinutes(date(0)), 0)).toBe(true);
  });
});
