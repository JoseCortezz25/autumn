import { describe, expect, it } from 'vitest';
import { dayIndexFromKey } from './calendar-day';
import {
  countsByDayIndex,
  currentStreak,
  longestStreak,
  summarizeNoteStats
} from './note-stats-summary';

const TODAY = dayIndexFromKey('2026-10-28') ?? 0;

describe('streaks', () => {
  it('counts back from today when today has a note', () => {
    const days = new Set([TODAY, TODAY - 1, TODAY - 2, TODAY - 4]);
    expect(currentStreak(days, TODAY)).toBe(3);
  });

  it('keeps yesterday’s streak alive until today is over', () => {
    const days = new Set([TODAY - 1, TODAY - 2]);
    expect(currentStreak(days, TODAY)).toBe(2);
  });

  it('is broken by a day without notes before yesterday', () => {
    expect(currentStreak(new Set([TODAY - 2, TODAY - 3]), TODAY)).toBe(0);
    expect(currentStreak(new Set(), TODAY)).toBe(0);
  });

  it('ignores future days for the current streak', () => {
    expect(currentStreak(new Set([TODAY + 1, TODAY]), TODAY)).toBe(1);
  });

  it('finds the longest run anywhere in history', () => {
    const days = new Set([1, 2, 3, 10, 11, 12, 13, 20]);
    expect(longestStreak(days)).toBe(4);
    expect(longestStreak(new Set())).toBe(0);
    expect(longestStreak(new Set([5]))).toBe(1);
  });
});

describe('summarizeNoteStats', () => {
  it('derives tiles from the Rust snapshot', () => {
    const stats = {
      totalNotes: 9,
      totalGroups: 2,
      totalLinks: 5,
      dailyCounts: [
        { day: '2025-01-01', count: 3 },
        { day: '2025-10-28', count: 1 }, // 365 days ago: outside
        { day: '2025-10-29', count: 2 }, // 364 days ago: inside
        { day: '2026-10-27', count: 1 },
        { day: '2026-10-28', count: 2 },
        { day: 'garbage', count: 7 }
      ]
    };
    const counts = countsByDayIndex(stats.dailyCounts);
    expect(counts.size).toBe(5);
    expect(summarizeNoteStats(stats, counts, TODAY)).toEqual({
      totalNotes: 9,
      notesLastYear: 5,
      currentStreak: 2,
      longestStreak: 2,
      totalGroups: 2,
      totalLinks: 5
    });
  });
});
