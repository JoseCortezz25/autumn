import { describe, expect, it } from 'vitest';
import { formatMeetingDate, formatMeetingDuration } from './meeting-summary';

const DEC_4_2026_1405_UTC = Date.UTC(2026, 11, 4, 14, 5);

describe('formatMeetingDate', () => {
  it('leaves the year out for a meeting of the current year', () => {
    expect(
      formatMeetingDate(
        DEC_4_2026_1405_UTC,
        Date.UTC(2026, 11, 20),
        'en-US',
        'UTC'
      )
    ).toBe('Dec 4, 2:05 PM');
  });

  it('shows the year for a meeting of another year', () => {
    expect(
      formatMeetingDate(
        DEC_4_2026_1405_UTC,
        Date.UTC(2027, 0, 2),
        'en-US',
        'UTC'
      )
    ).toBe('Dec 4, 2026, 2:05 PM');
  });

  it('compares years in the given time zone', () => {
    const newYearsEveUtc = Date.UTC(2026, 11, 31, 23, 30);
    // Already 2027 in Tokyo, like `now`.
    expect(
      formatMeetingDate(
        newYearsEveUtc,
        Date.UTC(2027, 0, 1, 12),
        'en-US',
        'Asia/Tokyo'
      )
    ).toBe('Jan 1, 8:30 AM');
  });
});

describe('formatMeetingDuration', () => {
  it('counts seconds under a minute', () => {
    expect(formatMeetingDuration(0)).toBe('0 s');
    expect(formatMeetingDuration(59_999)).toBe('59 s');
    expect(formatMeetingDuration(-5)).toBe('0 s');
  });

  it('counts whole minutes under an hour', () => {
    expect(formatMeetingDuration(60_000)).toBe('1 min');
    expect(formatMeetingDuration(42 * 60_000 + 59_000)).toBe('42 min');
  });

  it('counts hours and minutes from an hour', () => {
    expect(formatMeetingDuration(60 * 60_000)).toBe('1 h');
    expect(formatMeetingDuration(65 * 60_000)).toBe('1 h 5 min');
    expect(formatMeetingDuration(150 * 60_000 + 30_000)).toBe('2 h 30 min');
  });
});
