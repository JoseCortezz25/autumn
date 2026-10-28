export const noteMessages = {
  sidebar: {
    searchLabel: 'Search notes',
    searchPlaceholder: 'Search',
    newNote: 'New note',
    newGroup: 'New group',
    ungrouped: 'Ungrouped',
    searchResults: 'Results',
    noResults: 'No notes match your search.',
    emptyGroup: 'No notes',
    noteActions: (title: string) => `Actions for ${title}`,
    groupActions: (name: string) => `Actions for group ${name}`,
    toggleGroup: (name: string) => `Toggle group ${name}`,
    moveToHeading: 'Move to',
    newNoteInGroup: 'New note here',
    renameGroup: 'Rename group',
    deleteGroup: 'Delete group',
    deleteNote: 'Delete note',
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
    modeLabel: 'Editor mode',
    modeEdit: (modifier: string) => `Edit (${modifier}E)`,
    modeView: (modifier: string) => `View (${modifier}E)`,
    editorLabel: 'Note content (Markdown)',
    editorPlaceholder: 'Start writing in Markdown…',
    titleFirstHint:
      'Give your note a title, then press Enter to start writing.',
    emptyNote: (modifier: string) =>
      `This note is empty. Switch to Edit (${modifier}E) to start writing.`,
    emptyNoteReadOnly: 'This note is empty.',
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
    updatedAt: (formatted: string) => `Edited ${formatted}`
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
