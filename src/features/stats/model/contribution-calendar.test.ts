import { describe, expect, it } from 'vitest';
import { dayIndexFromKey } from './calendar-day';
import {
  CALENDAR_DAYS,
  buildContributionCalendar,
  contributionLevel
} from './contribution-calendar';

const day = (key: string) => {
  const index = dayIndexFromKey(key);
  if (index === null) {
    throw new Error(key);
  }
  return index;
};

describe('contributionLevel', () => {
  it('maps calm counts one-to-one and scales busy ones', () => {
    expect([0, 1, 2, 3, 4].map(count => contributionLevel(count, 4))).toEqual([
      0, 1, 2, 3, 4
    ]);
    // A single note on the busiest day is still level 1, not 4.
    expect(contributionLevel(1, 1)).toBe(1);
    expect(
      [1, 3, 4, 6, 7, 9, 10, 12].map(c => contributionLevel(c, 12))
    ).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
    expect(contributionLevel(-1, 4)).toBe(0);
  });
});

describe('buildContributionCalendar', () => {
  const today = day('2026-10-28'); // Wednesday

  it('spans 53 Monday-first weeks ending in the current week', () => {
    const calendar = buildContributionCalendar(new Map(), today);
    expect(calendar.busiestDayIndex).toBeNull();
    expect(calendar.weeks).toHaveLength(53);
    expect(calendar.weeks.every(week => week.length === 7)).toBe(true);
    expect(calendar.firstDayIndex).toBe(today - (CALENDAR_DAYS - 1));
    const first = calendar.weeks[0];
    expect(first[0].dayIndex).toBe(day('2025-10-27')); // a Monday
    const inRange = calendar.weeks.flat().filter(cell => cell.isInRange);
    expect(inRange).toHaveLength(CALENDAR_DAYS);
    const last = calendar.weeks[52];
    // Wed is today; Thu–Sun are future padding.
    expect(last.map(cell => cell.isInRange)).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
      false
    ]);
  });

  it('counts only days inside the window and assigns levels', () => {
    const counts = new Map([
      [today, 3],
      [today - 10, 1],
      [today - 400, 9]
    ]);
    const calendar = buildContributionCalendar(counts, today);
    expect(calendar.total).toBe(4);
    expect(calendar.maxCount).toBe(3);
    expect(calendar.busiestDayIndex).toBe(today);
    const cells = calendar.weeks.flat();
    expect(cells.find(cell => cell.dayIndex === today)?.level).toBe(3);
    expect(cells.find(cell => cell.dayIndex === today - 10)?.level).toBe(1);
    expect(cells.some(cell => cell.dayIndex === today - 400)).toBe(false);
  });

  it('labels each month once and drops a cramped leading label', () => {
    const calendar = buildContributionCalendar(new Map(), today);
    const months = calendar.monthLabels.map(label => label.month);
    // Window starts 2025-10-29: the partial October column is dropped.
    expect(months).toEqual([10, 11, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const columns = calendar.monthLabels.map(label => label.column);
    expect([...columns].sort((a, b) => a - b)).toEqual(columns);
    expect(new Set(columns).size).toBe(columns.length);
  });

  it('starts a full grid when today is a Sunday', () => {
    const sunday = day('2026-11-01');
    const calendar = buildContributionCalendar(new Map(), sunday);
    expect(calendar.weeks).toHaveLength(53);
    expect(calendar.weeks[52].every(cell => cell.isInRange)).toBe(true);
    expect(calendar.weeks[0].filter(cell => cell.isInRange)).toHaveLength(1);
  });
});
