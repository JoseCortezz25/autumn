export const tabMessages = {
  stripLabel: 'Open notes',
  closeTab: (title: string) => `Close ${title}`,
  splitView: 'Split view',
  closeSplit: 'Close split view',
  /** Tooltip of the split toggle while it cannot pair two notes. */
  splitUnavailable: 'Split view needs two open notes (double-click a note)',
  /** Accessible name of a split pair chip. */
  pairLabel: (first: string, second: string) =>
    `Split view: ${first} and ${second}`,
  divider: 'Resize split panes'
} as const;
