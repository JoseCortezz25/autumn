/** Calm editorial date line for the home ("Wednesday, October 28"). */
export function formatToday(date: Date, locale?: string): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    month: 'long',
    day: 'numeric'
  }).format(date);
}
