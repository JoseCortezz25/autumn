import { describe, expect, it } from 'vitest';
import {
  CALENDAR_WEEKS,
  DAYS_PER_WEEK,
  addDays,
  addMonths,
  addMonthsToDate,
  formatDisplayDate,
  formatIsoDate,
  formatMonthLabel,
  localDate,
  monthGrid,
  parseIsoDate,
  parseTypedDate,
  weekdayLabels
} from './calendar-date';

describe('stored dates', () => {
  it('reads and writes YYYY-MM-DD real dates only', () => {
    expect(parseIsoDate('2024-02-29')).toEqual({
      year: 2024,
      month: 2,
      day: 29
    });
    expect(parseIsoDate('2023-02-29')).toBeNull();
    expect(parseIsoDate('2024-13-01')).toBeNull();
    expect(parseIsoDate('2024-2-9')).toBeNull();
    expect(parseIsoDate(20240229)).toBeNull();
    expect(parseIsoDate(null)).toBeNull();
    expect(formatIsoDate({ year: 2025, month: 8, day: 4 })).toBe('2025-08-04');
  });

  it('reads typed dates leniently but never invents one', () => {
    expect(parseTypedDate(' 2025-8-4 ')).toEqual({
      year: 2025,
      month: 8,
      day: 4
    });
    expect(parseTypedDate('2025/08/04')).toEqual({
      year: 2025,
      month: 8,
      day: 4
    });
    expect(parseTypedDate('2025-02-30')).toBeNull();
    expect(parseTypedDate('Aug 4')).toBeNull();
    expect(parseTypedDate('')).toBeNull();
  });
});

describe('date arithmetic', () => {
  it('moves by days and months across year ends', () => {
    expect(addDays({ year: 2025, month: 12, day: 31 }, 1)).toEqual({
      year: 2026,
      month: 1,
      day: 1
    });
    expect(addMonths({ year: 2025, month: 1 }, -1)).toEqual({
      year: 2024,
      month: 12
    });
    expect(addMonths({ year: 2025, month: 12 }, 1)).toEqual({
      year: 2026,
      month: 1
    });
    expect(addMonthsToDate({ year: 2025, month: 1, day: 31 }, 1)).toEqual({
      year: 2025,
      month: 2,
      day: 28
    });
    expect(localDate(new Date(2026, 11, 1, 23, 30))).toEqual({
      year: 2026,
      month: 12,
      day: 1
    });
  });
});

describe('month grid', () => {
  it('has six Monday-first weeks with the adjacent months muted', () => {
    // August 2025 starts on a Friday.
    const days = monthGrid({ year: 2025, month: 8 });
    expect(days).toHaveLength(CALENDAR_WEEKS * DAYS_PER_WEEK);
    expect(days[0]?.iso).toBe('2025-07-28');
    expect(days[0]?.isInMonth).toBe(false);
    expect(days[4]?.iso).toBe('2025-08-01');
    expect(days[4]?.isInMonth).toBe(true);
    expect(days[34]?.iso).toBe('2025-08-31');
    expect(days[35]?.iso).toBe('2025-09-01');
    expect(days[41]?.iso).toBe('2025-09-07');
    expect(days.filter(day => day.isInMonth)).toHaveLength(31);
  });

  it('starts on the 1st when the month starts on a Monday', () => {
    // September 2025 starts on a Monday.
    const days = monthGrid({ year: 2025, month: 9 });
    expect(days[0]?.iso).toBe('2025-09-01');
    expect(days[41]?.iso).toBe('2025-10-12');
  });

  it('handles leap Februaries', () => {
    const days = monthGrid({ year: 2024, month: 2 });
    expect(days.filter(day => day.isInMonth)).toHaveLength(29);
  });
});

describe('labels', () => {
  it('names months, dates and weekdays in the locale', () => {
    expect(formatMonthLabel({ year: 2025, month: 8 }, 'en-US')).toBe(
      'Aug 2025'
    );
    expect(formatDisplayDate({ year: 2025, month: 8, day: 14 }, 'en-US')).toBe(
      'Aug 14, 2025'
    );
    expect(weekdayLabels('en-US').map(label => label.short)).toEqual([
      'Mo',
      'Tu',
      'We',
      'Th',
      'Fr',
      'Sa',
      'Su'
    ]);
    expect(weekdayLabels('en-US')[0]?.long).toBe('Monday');
  });
});
