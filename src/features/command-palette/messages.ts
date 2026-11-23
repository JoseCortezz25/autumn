export const commandPaletteMessages = {
  dialogLabel: 'Command palette',
  searchLabel: 'Search commands and notes',
  placeholder: 'Type a command or search…',
  resultsLabel: 'Commands and notes',
  noResults: 'No results',
  sections: {
    navigation: 'Navigation',
    notes: 'Notes',
    actions: 'Actions'
  },
  current: 'Current',
  commands: {
    home: 'Home',
    graph: 'Graph view',
    closeGraph: 'Close graph view',
    settings: 'Settings',
    newNote: 'New note',
    newNoteInGroup: (groupName: string) => `New note in ${groupName}`,
    newMeeting: 'New meeting',
    newGroup: 'New group',
    showSidebar: 'Show sidebar',
    hideSidebar: 'Hide sidebar',
    switchToRaw: 'Switch to raw Markdown',
    switchToLive: 'Switch to live preview',
    themeLight: 'Light theme',
    themeDark: 'Dark theme',
    themeSystem: 'System theme',
    exportNote: 'Export note as Markdown…',
    exportNotePdf: 'Export note as PDF…',
    reloadNotes: 'Reload notes',
    splitView: 'Split view',
    closeSplit: 'Close split view',
    leavesOn: 'Falling leaves: turn on',
    leavesOff: 'Falling leaves: turn off'
  },
  /** Extra words the query may match, per command. */
  keywords: {
    home: ['start', 'dashboard'],
    graph: ['links', 'map'],
    settings: ['preferences', 'options', 'shortcuts'],
    newNote: ['create', 'add'],
    newMeeting: ['record', 'recording', 'audio', 'transcript'],
    newGroup: ['folder', 'create'],
    sidebar: ['panel', 'toggle'],
    editorMode: ['raw', 'live', 'markdown', 'mode', 'toggle'],
    theme: ['appearance', 'mode', 'color'],
    exportNote: ['download', 'md', 'save'],
    exportNotePdf: ['download', 'pdf', 'print', 'save'],
    reloadNotes: ['refresh', 'sync', 'update'],
    splitView: ['pane', 'side by side', 'columns', 'tab group'],
    leaves: ['autumn', 'ambient', 'animation', 'ascii', 'falling', 'fall']
  }
} as const;
