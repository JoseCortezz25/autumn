import { meetingMessages } from '../messages';

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

/**
 * When an ended meeting was recorded, as its row shows it: "Dec 4, 2:05 PM",
 * with the year only when it is not the current one. Locale and time zone
 * default to the system's (tests pin them).
 */
export function formatMeetingDate(
  timestamp: number,
  now: number,
  locale?: string,
  timeZone?: string
): string {
  const yearOf = (value: number) =>
    new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone }).format(
      value
    );
  const isThisYear = yearOf(timestamp) === yearOf(now);
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    year: isThisYear ? undefined : 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone
  }).format(timestamp);
}

/**
 * How long an ended recording lasted, rounded down to what a reader needs:
 * seconds under a minute, minutes under an hour, then hours and minutes.
 */
export function formatMeetingDuration(milliseconds: number): string {
  const totalSeconds = Math.floor(Math.max(0, milliseconds) / MS_PER_SECOND);
  const copy = meetingMessages.block.duration;
  if (totalSeconds < SECONDS_PER_MINUTE) {
    return copy.seconds(totalSeconds);
  }
  const totalMinutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
  if (totalMinutes < MINUTES_PER_HOUR) {
    return copy.minutes(totalMinutes);
  }
  return copy.hours(
    Math.floor(totalMinutes / MINUTES_PER_HOUR),
    totalMinutes % MINUTES_PER_HOUR
  );
}
