import { describe, expect, it } from 'vitest';
import { formatNoteTimestamp } from './format-timestamp';

describe('formatNoteTimestamp', () => {
  const now = new Date(2026, 9, 28, 15, 0).getTime();

  it('shows time for today', () => {
    const value = formatNoteTimestamp(
      new Date(2026, 9, 28, 9, 5).getTime(),
      now,
      'en-US'
    );
    expect(value).toBe('9:05 AM');
  });

  it('shows month and day this year, adding the year otherwise', () => {
    expect(
      formatNoteTimestamp(new Date(2026, 2, 3).getTime(), now, 'en-US')
    ).toBe('Mar 3');
    expect(
      formatNoteTimestamp(new Date(2024, 2, 3).getTime(), now, 'en-US')
    ).toBe('Mar 3, 2024');
  });
});
