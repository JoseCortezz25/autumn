export const tabMessages = {
  stripLabel: 'Open notes',
  reorderHint: 'Use Alt+Shift+Left or Right to move this tab.',
  closeTab: (title: string) => `Close ${title}`,
  splitView: 'Split view',
  closeSplit: 'Close split view',
  /** Tooltip of the split toggle while it cannot pair two notes. */
  splitUnavailable: 'Split view needs two open notes (double-click a note)',
  /** Accessible name of a split pair chip. */
  pairLabel: (first: string, second: string) =>
    `Split view: ${first} and ${second}`,
  divider: 'Resize split panes',
  /** Drop hints while a note is dragged over the main area. */
  drop: {
    toSide: 'Open to the side',
    onPane: 'Open here',
    open: 'Open note'
  }
} as const;
