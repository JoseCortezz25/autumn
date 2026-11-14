import { describe, expect, it } from 'vitest';
import {
  appNameFromSearch,
  callMeetingTitle,
  formatCallTime,
  isDismissKey
} from './call-prompt';
import type { PromptKeyInput } from './call-prompt';

const LABELS = {
  meetingTitle: (appName: string, when: string) => `${appName} call · ${when}`,
  unknownAppTitle: (when: string) => `Call · ${when}`
};

function keyInput(overrides: Partial<PromptKeyInput>): PromptKeyInput {
  return {
    key: '',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    repeat: false,
    ...overrides
  };
}

describe('appNameFromSearch', () => {
  it('reads the decoded app name from the route query', () => {
    expect(appNameFromSearch('?window=call-prompt&app=Microsoft+Teams')).toBe(
      'Microsoft Teams'
    );
    expect(appNameFromSearch('?window=call-prompt&app=A+%26+B')).toBe('A & B');
  });

  it('returns null when the app is unknown or blank', () => {
    expect(appNameFromSearch('?window=call-prompt')).toBeNull();
    expect(appNameFromSearch('?window=call-prompt&app=+++')).toBeNull();
  });

  it('caps very long names', () => {
    const long = 'x'.repeat(200);
    expect(appNameFromSearch(`?app=${long}`)).toHaveLength(60);
  });
});

describe('callMeetingTitle', () => {
  const date = new Date(2026, 10, 13, 14, 7);

  it('names the app and the date and time of the call', () => {
    expect(callMeetingTitle('Zoom', date, LABELS, 'en-US')).toBe(
      `Zoom call · ${formatCallTime(date, 'en-US')}`
    );
    expect(formatCallTime(date, 'en-US')).toMatch(/Nov 13.*2:07/);
  });

  it('uses the generic title for an unknown app', () => {
    expect(callMeetingTitle(null, date, LABELS, 'en-US')).toBe(
      `Call · ${formatCallTime(date, 'en-US')}`
    );
  });
});

describe('isDismissKey', () => {
  it('treats a plain Escape as Not now', () => {
    expect(isDismissKey(keyInput({ key: 'Escape' }))).toBe(true);
  });

  it('ignores other keys, modifiers and auto-repeat', () => {
    expect(isDismissKey(keyInput({ key: 'Enter' }))).toBe(false);
    expect(isDismissKey(keyInput({ key: 'Escape', metaKey: true }))).toBe(
      false
    );
    expect(isDismissKey(keyInput({ key: 'Escape', repeat: true }))).toBe(false);
  });
});
