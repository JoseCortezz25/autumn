export const graphMessages = {
  title: 'Graph',
  modeLabel: 'Graph scope',
  modeGlobal: 'All notes',
  modeLocal: 'Local',
  depthLabel: 'Link depth',
  depth: (depth: number) => `${depth} ${depth === 1 ? 'hop' : 'hops'}`,
  showOrphans: 'Orphans',
  showOrphansHint: 'Show notes without links',
  showGhosts: 'Unresolved',
  showGhostsHint: 'Show links to notes that do not exist yet',
  searchLabel: 'Highlight notes',
  searchPlaceholder: 'Highlight…',
  close: (shortcut: string) => `Back to editor (${shortcut})`,
  canvasLabel: (nodes: number, links: number) =>
    `Graph of ${nodes} notes and ${links} links. Click a node to open it.`,
  emptyTitle: 'Nothing to graph yet',
  emptyDescription:
    'Create notes and connect them with [[Note title]] links to see them here.',
  emptyFiltered: 'No notes match the current filters.',
  loadFailed: 'The graph could not be loaded.',
  loading: 'Loading graph…',
  ghostSuffix: ' (not created yet)'
} as const;
