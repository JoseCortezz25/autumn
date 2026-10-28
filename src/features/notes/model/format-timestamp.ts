/** Compact, locale-aware timestamp for the sidebar and note header. */
export function formatNoteTimestamp(
  timestampMs: number,
  nowMs: number,
  locale?: string
): string {
  const date = new Date(timestampMs);
  const now = new Date(nowMs);
  const isSameDay = date.toDateString() === now.toDateString();
  if (isSameDay) {
    return new Intl.DateTimeFormat(locale, {
      hour: 'numeric',
      minute: '2-digit'
    }).format(date);
  }
  const isSameYear = date.getFullYear() === now.getFullYear();
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    year: isSameYear ? undefined : 'numeric'
  }).format(date);
}
