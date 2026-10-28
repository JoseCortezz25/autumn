import type { NoteStatsDto } from '../api/stats.contracts';
import { dayIndexFromKey } from './calendar-day';
import { CALENDAR_DAYS } from './contribution-calendar';

export interface NoteStatsSummary {
  totalNotes: number;
  /** Notes created today or in the 364 days before. */
  notesLastYear: number;
  currentStreak: number;
  longestStreak: number;
  totalGroups: number;
  totalLinks: number;
}

/** `YYYY-MM-DD` counts from Rust keyed by local day index; bad keys dropped. */
export function countsByDayIndex(
  dailyCounts: NoteStatsDto['dailyCounts']
): Map<number, number> {
  const counts = new Map<number, number>();
  for (const entry of dailyCounts) {
    const dayIndex = dayIndexFromKey(entry.day);
    if (dayIndex !== null && entry.count > 0) {
      counts.set(dayIndex, (counts.get(dayIndex) ?? 0) + entry.count);
    }
  }
  return counts;
}

/**
 * Consecutive days with at least one note, ending today — or yesterday, so a
 * streak stays alive until the day is over without a note. Future days
 * (clock skew) are ignored.
 */
export function currentStreak(
  activeDays: ReadonlySet<number>,
  todayIndex: number
): number {
  let day = activeDays.has(todayIndex) ? todayIndex : todayIndex - 1;
  let streak = 0;
  while (activeDays.has(day)) {
    streak += 1;
    day -= 1;
  }
  return streak;
}

/** Longest run of consecutive active days in the whole history. */
export function longestStreak(activeDays: ReadonlySet<number>): number {
  const sorted = [...activeDays].sort((a, b) => a - b);
  let longest = 0;
  let run = 0;
  let previous = Number.NaN;
  for (const day of sorted) {
    run = day === previous + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = day;
  }
  return longest;
}

export function summarizeNoteStats(
  stats: NoteStatsDto,
  counts: ReadonlyMap<number, number>,
  todayIndex: number
): NoteStatsSummary {
  const activeDays = new Set(counts.keys());
  let notesLastYear = 0;
  for (const [day, count] of counts) {
    if (day <= todayIndex && day > todayIndex - CALENDAR_DAYS) {
      notesLastYear += count;
    }
  }
  return {
    totalNotes: stats.totalNotes,
    notesLastYear,
    currentStreak: currentStreak(activeDays, todayIndex),
    longestStreak: longestStreak(activeDays),
    totalGroups: stats.totalGroups,
    totalLinks: stats.totalLinks
  };
}
