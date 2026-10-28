const count = (value: number, one: string, other: string) =>
  `${value.toLocaleString()} ${value === 1 ? one : other}`;

export const statsMessages = {
  title: 'Stats',
  totalLabel: (total: number) =>
    total === 1 ? 'note written' : 'notes written',
  lastYear: (value: number) =>
    `${value.toLocaleString()} in the last 12 months`,
  busiestDay: (date: string, value: number) =>
    `busiest day ${date} (${count(value, 'note', 'notes')})`,
  facts: {
    label: 'Note statistics',
    currentStreak: 'Current streak',
    longestStreak: 'Longest streak',
    groups: 'Groups',
    links: 'Links',
    days: (value: number) => (value === 1 ? 'day' : 'days')
  },
  heatmap: {
    title: 'Activity',
    label: 'Notes created per day over the last year',
    caption: (value: number) =>
      `${count(value, 'note', 'notes')} in the last year`,
    cell: (value: number, date: string) =>
      value === 0
        ? `No notes on ${date}`
        : `${count(value, 'note', 'notes')} on ${date}`,
    less: 'Less',
    more: 'More',
    keyboardHint: 'Use the arrow keys to move between days.'
  },
  loading: 'Loading stats…',
  loadFailed: 'Stats could not be loaded.'
} as const;
