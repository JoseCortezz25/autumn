export const noteMessages = {
  sidebar: {
    searchLabel: 'Search notes',
    searchPlaceholder: 'Search',
    newNote: 'New note',
    newNoteWithShortcut: (shortcut: string) => `New note (${shortcut})`,
    newGroup: 'New group',
    ungrouped: 'Ungrouped',
    searchResults: 'Results',
    noResults: 'No notes match your search.',
    emptyGroup: 'No notes',
    noteActions: (title: string) => `Actions for ${title}`,
    groupActions: (name: string) => `Actions for group ${name}`,
    toggleGroup: (name: string) => `Toggle group ${name}`,
    moveToHeading: 'Move to',
    newNoteInGroup: 'New note in this group',
    newNoteInGroupButton: (name: string) => `New note in ${name}`,
    renameGroup: 'Rename group',
    deleteGroup: 'Delete group',
    deleteNote: 'Delete note',
    exportNote: 'Export as Markdown…',
    exportGroup: 'Export group as Markdown…',
    noteCount: (count: number) => `${count}`,
    loadFailed: 'Notes could not be loaded.',
    retry: 'Retry'
  },
  deleteDialog: {
    title: 'Delete note?',
    description: (title: string) =>
      `“${title}” will be permanently deleted. This cannot be undone.`,
    confirm: 'Delete note'
  },
  workspace: {
    emptyTitle: 'No note selected',
    emptyDescription: 'Select a note from the sidebar or create a new one.',
    emptyShortcut: (modifier: string) => `${modifier}N creates a note`,
    titleLabel: 'Note title',
    titlePlaceholder: 'Untitled',
    modeLabel: 'Editing mode',
    modeRaw: (modifier: string) => `Raw Markdown (${modifier}E)`,
    modeLive: (modifier: string) => `Live preview (${modifier}E)`,
    exportNote: 'Export as Markdown',
    editorLabel: 'Note content (Markdown)',
    editorPlaceholder: 'Start writing in Markdown…',
    titleFirstHint:
      'Give your note a title, then press Enter to start writing.',
    dropImageTitle: 'Drop to add image',
    dropImageAtCursor: 'It will be inserted at the cursor.',
    dropImageAtEnd: 'It will be added at the end of the note.',
    loading: 'Loading note…',
    loadFailed: 'This note could not be opened.',
    missing: 'This note no longer exists.',
    conflictNotice:
      'This note was changed elsewhere. The latest version was loaded.',
    uploadingImage: 'Adding image…',
    remoteImageBlocked: (alt: string) =>
      alt ? `Remote image blocked: ${alt}` : 'Remote image blocked',
    imageUnavailable: (alt: string) =>
      alt ? `Image unavailable: ${alt}` : 'Image unavailable',
    taskCheckbox: 'Toggle task (⌘/Ctrl+Enter)',
    localGraph: 'Local graph',
    updatedAt: (formatted: string) => `Edited ${formatted}`
  },
  links: {
    open: (target: string) => `Open “${target}”`,
    ambiguous: (target: string, count: number) =>
      `${count} notes are titled “${target}”. Opens the oldest.`,
    create: (target: string) =>
      `“${target}” does not exist yet. Click to create it.`,
    openFailed: 'The linked note could not be opened.'
  },
  backlinks: {
    title: 'Linked mentions',
    toggle: (isCollapsed: boolean) =>
      isCollapsed ? 'Show linked mentions' : 'Hide linked mentions',
    count: (count: number) => `${count}`,
    empty: 'No other notes link here yet.',
    linkCount: (count: number) => (count > 1 ? `${count} links` : '')
  },
  saveStatus: {
    idle: '',
    pending: 'Unsaved changes',
    saving: 'Saving…',
    saved: 'Saved',
    error: 'Not saved'
  },
  untitled: 'Untitled'
} as const;
