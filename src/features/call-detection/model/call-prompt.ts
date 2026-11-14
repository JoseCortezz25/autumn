/**
 * Pure rules of the call prompt window (`?window=call-prompt&app=<name>`).
 *
 * Keyboard contract (while the prompt has focus; ignored with a modifier key
 * or auto-repeat): Escape means "Not now". Record is the focused button, so
 * Enter or Space records.
 */

/** Longest app name shown; the Rust side sends short known names. */
const MAX_APP_NAME_LENGTH = 60;

/** App name from the route query, or `null` when the app is unknown. */
export function appNameFromSearch(search: string): string | null {
  const raw = new URLSearchParams(search).get('app');
  const name = raw?.trim() ?? '';
  if (name === '') {
    return null;
  }
  return name.slice(0, MAX_APP_NAME_LENGTH);
}

/**
 * Date-and-time label for the meeting title, following the note timestamp
 * convention (short month, day, time), e.g. "Nov 13, 2:07 PM".
 */
export function formatCallTime(date: Date, locale?: string): string {
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  }).format(date);
}

export interface CallTitleLabels {
  meetingTitle: (appName: string, when: string) => string;
  unknownAppTitle: (when: string) => string;
}

/** Title of the meeting note for a call in `appName` (or an unknown app). */
export function callMeetingTitle(
  appName: string | null,
  date: Date,
  labels: CallTitleLabels,
  locale?: string
): string {
  const when = formatCallTime(date, locale);
  return appName === null
    ? labels.unknownAppTitle(when)
    : labels.meetingTitle(appName, when);
}

export interface PromptKeyInput {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  repeat: boolean;
}

/** True when the key means "Not now". */
export function isDismissKey(input: PromptKeyInput): boolean {
  if (input.ctrlKey || input.metaKey || input.altKey || input.repeat) {
    return false;
  }
  return input.key === 'Escape';
}
