import {
  DAYS_PER_WEEK,
  dayIndexToUtcDate,
  mondayFirstWeekday
} from './calendar-day';

/** Days shown: today plus the 364 before it (GitHub's "last year"). */
export const CALENDAR_DAYS = 365;
export const CONTRIBUTION_LEVEL_COUNT = 5;
/** A month label needs this many columns before the next one to fit. */
const MIN_LABEL_GAP_COLUMNS = 3;
/** Scale floor: with few notes per day, 1 note is not already "full". */
const MIN_LEVEL_SCALE = 4;

export type ContributionLevel = 0 | 1 | 2 | 3 | 4;

export interface CalendarCell {
  dayIndex: number;
  count: number;
  level: ContributionLevel;
  /** `false` for padding before the window or after today. */
  isInRange: boolean;
}

export interface MonthLabel {
  column: number;
  /** 0–11, read in UTC from `dayIndexToUtcDate`. */
  month: number;
}

export interface ContributionCalendar {
  /** One column per Monday-first week, oldest first; 7 cells each. */
  weeks: CalendarCell[][];
  monthLabels: MonthLabel[];
  firstDayIndex: number;
  todayIndex: number;
  /** Notes created inside the window. */
  total: number;
  maxCount: number;
  /** Most recent day with `maxCount` notes; `null` for an empty window. */
  busiestDayIndex: number | null;
}

/**
 * Level 0 is "no notes"; 1–4 split `max(maxCount, 4)` into quarters, so a
 * calm year (1–4 notes a day) maps counts one-to-one and a busy one scales.
 */
export function contributionLevel(
  count: number,
  maxCount: number
): ContributionLevel {
  if (count <= 0) {
    return 0;
  }
  const scale = Math.max(maxCount, MIN_LEVEL_SCALE);
  const level = Math.ceil((count * 4) / scale);
  return Math.min(4, Math.max(1, level)) as ContributionLevel;
}

function monthLabels(weeks: CalendarCell[][]): MonthLabel[] {
  const labels: MonthLabel[] = [];
  let previousMonth = -1;
  weeks.forEach((week, column) => {
    const first = week.find(cell => cell.isInRange);
    if (!first) {
      return;
    }
    const month = dayIndexToUtcDate(first.dayIndex).getUTCMonth();
    if (month !== previousMonth) {
      labels.push({ column, month });
      previousMonth = month;
    }
  });
  // A partial leading month would overlap the next label: drop it.
  if (
    labels.length > 1 &&
    labels[1].column - labels[0].column < MIN_LABEL_GAP_COLUMNS
  ) {
    labels.shift();
  }
  return labels;
}

/** Builds the Monday-first heatmap grid ending at `todayIndex`. */
export function buildContributionCalendar(
  countsByDay: ReadonlyMap<number, number>,
  todayIndex: number,
  days: number = CALENDAR_DAYS
): ContributionCalendar {
  const firstDayIndex = todayIndex - (days - 1);
  const gridStart = firstDayIndex - mondayFirstWeekday(firstDayIndex);
  const gridEnd =
    todayIndex + (DAYS_PER_WEEK - 1 - mondayFirstWeekday(todayIndex));

  let total = 0;
  let maxCount = 0;
  let busiestDayIndex: number | null = null;
  for (let day = firstDayIndex; day <= todayIndex; day += 1) {
    const count = countsByDay.get(day) ?? 0;
    total += count;
    if (count > 0 && count >= maxCount) {
      maxCount = count;
      busiestDayIndex = day;
    }
  }

  const weeks: CalendarCell[][] = [];
  for (let start = gridStart; start <= gridEnd; start += DAYS_PER_WEEK) {
    const week: CalendarCell[] = [];
    for (let offset = 0; offset < DAYS_PER_WEEK; offset += 1) {
      const dayIndex = start + offset;
      const isInRange = dayIndex >= firstDayIndex && dayIndex <= todayIndex;
      const count = isInRange ? (countsByDay.get(dayIndex) ?? 0) : 0;
      week.push({
        dayIndex,
        count,
        level: contributionLevel(count, maxCount),
        isInRange
      });
    }
    weeks.push(week);
  }

  return {
    weeks,
    monthLabels: monthLabels(weeks),
    firstDayIndex,
    todayIndex,
    total,
    maxCount,
    busiestDayIndex
  };
}
