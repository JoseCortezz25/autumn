import { describe, expect, it } from 'vitest';
import { formatNoteCreatedAt, formatNoteTimestamp } from './format-timestamp';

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

describe('formatNoteCreatedAt', () => {
  it('shows the full date and time, even for today', () => {
    const value = formatNoteCreatedAt(
      new Date(2026, 10, 12, 14, 7).getTime(),
      'en-US'
    );
    expect(value).toMatch(/^November 12, 2026 at 2:07\sPM$/);
  });
});
