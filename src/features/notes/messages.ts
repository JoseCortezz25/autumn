export const noteMessages = {
  /** Toast after "Reload notes" (Cmd/Ctrl+R). */
  reloadedNotice: 'Notes reloaded',
  /** Entries of the export menus (note toolbar, note and group menus). */
  exportFormats: {
    markdown: 'Markdown (.md)',
    pdf: 'PDF (.pdf)'
  },
  /** Quick-note overlay (opened by a global shortcut from any app). */
  quickNote: {
    inputLabel: 'Quick note',
    placeholder: 'Write a note…',
    sendLabel: 'Create note',
    /** Enter creates, Shift+Enter adds a line, Escape closes. */
    hint: 'Enter to create · Shift+Enter for a new line · Esc to close'
  },
  sidebar: {
    searchLabel: 'Search notes',
    searchPlaceholder: 'Search',
    clearSearch: 'Clear search',
    /** Hover tooltip of a note row (its last update). */
    updatedTooltip: (timestamp: string) => `Updated ${timestamp}`,
    newNote: 'New note',
    newNoteWithShortcut: (shortcut: string) => `New note (${shortcut})`,
    newGroup: 'New group',
    ungrouped: 'Ungrouped',
    searchResults: 'Results',
    /** Section of the pinned notes (top of the panel, above Recent). */
    pinned: 'Pinned',
    togglePinned: 'Toggle pinned notes',
    pinNote: 'Pin note',
    unpinNote: 'Unpin note',
    /** Section of the notes recently opened or modified (top of the panel). */
    recent: 'Recent',
    toggleRecent: 'Toggle recent notes',
    noResults: 'No notes match your search.',
    emptyGroup: 'No notes',
    /** Bottom of a group with more top-level notes than the limit. */
    showMore: 'Show more',
    showLess: 'Show less',
    noteActions: (title: string) => `Actions for ${title}`,
    groupActions: (name: string) => `Actions for group ${name}`,
    toggleGroup: (name: string) => `Toggle group ${name}`,
    /** Opens the submenu of groups the note can move to. */
    moveTo: 'Move to',
    newNoteInGroup: 'New note in this group',
    newNoteInGroupButton: (name: string) => `New note in ${name}`,
    renameGroup: 'Rename group',
    deleteGroup: 'Delete group',
    deleteNote: 'Delete note',
    changeIcon: 'Change icon',
    addSubpage: 'Add subpage',
    moveToTopLevel: 'Move to top level',
    /** Accessible name of the chevron that shows or hides child pages. */
    toggleSubpages: (title: string) => `Toggle subpages of ${title}`,
    /** Hover "+" of a page row. */
    addSubpageTo: (title: string) => `Add a page inside ${title}`,
    /** Under an expanded page that has no child pages. */
    noPagesInside: 'No pages inside',
    /** Opens the submenu of export formats (`exportFormats`). */
    exportMenu: 'Export',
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
  /** A child page shown as a block (`<!-- page: <id> -->`) and `/page`. */
  pageLink: {
    command: 'Page',
    untitled: 'Untitled',
    notFound: 'Page not found',
    open: (title: string) => `Open page ${title}`
  },
  /** Removing a page block from its parent note deletes the page. */
  pageDeleteDialog: {
    title: (title: string) => `Delete «${title}»?`,
    titleMany: (count: number) => `Delete ${count} pages?`,
    /** `descendants`: notes below the page(s), deleted with them. */
    description: (pageCount: number, descendants: number) => {
      const permanence =
        pageCount === 1
          ? 'This page will be permanently deleted. There is no trash.'
          : 'These pages will be permanently deleted. There is no trash.';
      if (descendants === 0) {
        return permanence;
      }
      const cascade =
        descendants === 1
          ? '1 sub-page will also be deleted.'
          : `${descendants} sub-pages will also be deleted.`;
      return `${cascade} ${permanence}`;
    },
    confirm: 'Delete permanently',
    failed: 'The page could not be deleted.'
  },
  workspace: {
    fullWidth: 'Full width',
    titleLabel: 'Note title',
    titlePlaceholder: 'Untitled',
    modeRaw: (modifier: string) => `Raw Markdown (${modifier}E)`,
    modeLive: (modifier: string) => `Live preview (${modifier}E)`,
    exportMenu: 'Export note',
    noteOptions: 'Note options',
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
    tocTitle: 'Contents',
    tocEmpty: 'Add headings to this note to list them here.',
    imageResize: 'Drag to resize (double-click to reset)',
    tableColumnResize: 'Drag to resize the column (double-click to reset)',
    tableAddRow: 'Add a row',
    tableAddRowTitle: 'Add a row (or press Tab in the last cell)',
    imageOpen: (alt: string) => (alt ? `Open image: ${alt}` : 'Open image'),
    imageOptions: 'Image size options',
    imageCopy: 'Copy image',
    imageCopied: 'Image copied',
    imageCopyFailed: 'The image could not be copied',
    imageViewer: {
      title: 'Image preview',
      viewport: 'Image preview, scroll to inspect the image',
      zoomIn: 'Zoom in',
      zoomOut: 'Zoom out',
      resetZoom: 'Reset zoom',
      zoomLevel: (percent: number) => `${percent}%`
    },
    imageWidth: (width: number) => `${width} px`,
    imageSize: {
      toolbar: 'Image size',
      choices: {
        small: 'Small',
        medium: 'Medium',
        large: 'Large',
        full: 'Full',
        original: 'Original'
      },
      titles: {
        small: 'Small: 25% of the column',
        medium: 'Medium: 50% of the column',
        large: 'Large: 75% of the column',
        full: 'Full: the whole column width',
        original: 'Original size (removes the width)'
      }
    },
    backToTop: 'Back to top',
    localGraph: 'Local graph',
    updatedAt: (formatted: string) => `Edited ${formatted}`,
    createdAt: (formatted: string) => `Created ${formatted}`
  },
  /** A bare URL shown as a chip (block editor). */
  linkChip: {
    /** The chip's name while the page title is unknown: the site and the last part of the address. */
    name: ({ site, detail }: { site: string; detail: string | null }) =>
      detail === null ? site : `${site} · ${detail}`
  },
  codeBlock: {
    copy: 'Copy',
    copied: 'Copied',
    copyFailed: 'Copy failed',
    /** Accessible name of the copy button; `language` is the info string or the fallback. */
    copyLabel: (language: string) => `Copy ${language} code`,
    /** Stands in for the language in the copy button name when the fence has none. */
    languageFallback: 'plain text'
  },
  breadcrumb: {
    /** Accessible name of the navigation landmark above the note title. */
    navLabel: 'Note location',
    /** Visible text of the button that stands for hidden ancestors. */
    ellipsis: '…',
    /** Accessible name of that button (its title lists the full path). */
    ellipsisLabel: 'Hidden parent pages',
    /** Used when a database row's database name is not known. */
    databaseFallback: 'Database'
  },
  /** Find in note (Cmd/Ctrl+F): the bar above the editor. */
  find: {
    label: 'Find in note',
    placeholder: 'Find in note',
    matchPosition: (current: number, total: number) => `${current} of ${total}`,
    noResults: 'No results',
    previous: 'Previous match',
    next: 'Next match',
    close: 'Close find'
  },
  formatting: {
    toolbarLabel: 'Formatting',
    withShortcut: (label: string, shortcut: string) => `${label} (${shortcut})`,
    actions: {
      bold: 'Bold',
      italic: 'Italic',
      strike: 'Strikethrough',
      underline: 'Underline',
      code: 'Inline code',
      highlight: 'Highlight',
      link: 'Link',
      heading1: 'Heading 1',
      heading2: 'Heading 2',
      heading3: 'Heading 3',
      bulletList: 'Bulleted list',
      orderedList: 'Numbered list',
      taskList: 'Task list',
      quote: 'Quote',
      toggleTask: 'Check or uncheck tasks',
      focusToolbar: 'Focus the formatting toolbar',
      slashMenu: 'Insert a block (at the start of a line)'
    },
    slashCommands: {
      heading1: 'Heading 1',
      heading2: 'Heading 2',
      heading3: 'Heading 3',
      bulletList: 'Bulleted list',
      orderedList: 'Numbered list',
      taskList: 'Task list',
      quote: 'Quote',
      codeBlock: 'Code block',
      table: 'Table',
      divider: 'Divider',
      tableOfContents: 'Table of contents',
      image: 'Image',
      wikilink: 'Link to note',
      database: 'Database',
      meeting: 'Meeting',
      callout: 'Callout'
    },
    /** Column layouts (block editor): the `/` commands and accessible names. */
    columns: {
      commands: {
        columns2: '2 columns',
        columns3: '3 columns',
        columns4: '4 columns',
        columns5: '5 columns'
      },
      layout: (count: number) => `${count}-column layout`,
      column: (index: number, count: number) => `Column ${index} of ${count}`,
      /** Hint in a column that holds only an empty line. */
      emptyColumn: 'Type / to add a block'
    },
    highlightColors: {
      label: 'Highlight color',
      colors: {
        yellow: 'Yellow highlight',
        orange: 'Orange highlight',
        red: 'Red highlight',
        pink: 'Pink highlight',
        purple: 'Purple highlight',
        blue: 'Blue highlight',
        teal: 'Teal highlight',
        green: 'Green highlight',
        gray: 'Gray highlight'
      },
      remove: 'Remove highlight',
      back: 'Back to formatting'
    },
    textColors: {
      label: 'Text color',
      colors: {
        yellow: 'Yellow text',
        orange: 'Orange text',
        red: 'Red text',
        pink: 'Pink text',
        purple: 'Purple text',
        blue: 'Blue text',
        teal: 'Teal text',
        green: 'Green text',
        gray: 'Gray text'
      },
      remove: 'Remove text color',
      back: 'Back to formatting'
    },
    tableHeader: (column: number) => `Column ${column}`,
    linkUrlPlaceholder: 'url',
    /** The block handle at the left of a block and its menu (block editor). */
    blockMenu: {
      /** "+": adds an empty block (Option/Alt-click: above). */
      add: 'Add a block below',
      addTitle: (isMac: boolean) =>
        `Click to add a block below\n${isMac ? 'Option' : 'Alt'}-click to add a block above`,
      /** ⋮⋮: drags the block; a click opens the block menu. */
      handle: 'Block options',
      handleTitle: (shortcut: string) =>
        `Drag to move\nClick or press ${shortcut} to open the menu`,
      menu: 'Block options',
      turnInto: 'Turn into',
      kinds: {
        text: 'Text',
        heading1: 'Heading 1',
        heading2: 'Heading 2',
        heading3: 'Heading 3',
        bulletList: 'Bulleted list',
        orderedList: 'Numbered list',
        taskList: 'Task list',
        quote: 'Quote',
        codeBlock: 'Code block',
        callout: 'Callout'
      },
      duplicate: 'Duplicate',
      moveUp: 'Move up',
      moveDown: 'Move down',
      delete: 'Delete',
      /** A block in a column: removes the whole column layout. */
      deleteColumns: 'Delete columns',
      /** The section a table's block menu starts with. */
      table: {
        heading: 'Table',
        turnIntoDatabase: 'Turn into database',
        fitToWidth: 'Fit to width',
        headerRow: 'Header row',
        headerColumn: 'Header column'
      }
    },
    /** The search field at the top of the block, row and column menus. */
    menuSearch: {
      placeholder: 'Search actions…',
      label: 'Search actions',
      noResults: 'No matching actions'
    },
    /** A table's row and column handles (⋮⋮ pills) and their menus (block editor). */
    tableMenu: {
      rowMenu: 'Row options',
      columnMenu: 'Column options',
      rowHandle: 'Row options',
      rowHandleTitle: (shortcut: string) =>
        `Drag to move the row\nClick or press ${shortcut} to open the menu`,
      columnHandle: 'Column options',
      columnHandleTitle: (shortcut: string) =>
        `Drag to move the column\nClick or press ${shortcut} to open the menu`,
      headerRow: 'Header row',
      headerColumn: 'Header column',
      color: 'Color',
      defaultColor: 'Default',
      colors: {
        yellow: 'Yellow',
        orange: 'Orange',
        red: 'Red',
        pink: 'Pink',
        purple: 'Purple',
        blue: 'Blue',
        teal: 'Teal',
        green: 'Green',
        gray: 'Gray'
      },
      insertAbove: 'Insert above',
      insertBelow: 'Insert below',
      insertLeft: 'Insert left',
      insertRight: 'Insert right',
      duplicate: 'Duplicate',
      clearContents: 'Clear contents',
      delete: 'Delete'
    }
  },
  noteIcon: {
    /** Accessible name of the clickable page icon tile in the note header. */
    changeLabel: 'Change note icon',
    picker: {
      searchLabel: 'Search icons',
      searchPlaceholder: 'Search icons…',
      allCategories: 'All',
      categoryGroupLabel: 'Icon categories',
      colorGroupLabel: 'Icon color',
      randomAction: 'Random icon',
      resetAction: 'Reset to default icon',
      recentsHeading: 'Recently used',
      noResults: 'No icons match your search.',
      categoryNames: {
        writing: 'Writing',
        ideas: 'Ideas & Work',
        tech: 'Tech',
        planning: 'Planning',
        nature: 'Nature',
        creative: 'Creative',
        life: 'Life',
        people: 'People & Science'
      },
      colorNames: {
        default: 'Default',
        gray: 'Gray',
        orange: 'Orange',
        yellow: 'Yellow',
        green: 'Green',
        teal: 'Teal',
        blue: 'Blue',
        purple: 'Purple',
        pink: 'Pink',
        red: 'Red'
      }
    }
  },
  callout: {
    /** Body text of a new callout, selected so typing replaces it. */
    placeholder: 'Empty callout',
    /** Pencil button at the top-right of a callout: opens the color menu. */
    styleLabel: 'Callout style',
    colorGroup: 'Color',
    /** Icon box at the top-left of a callout: opens the emoji picker. */
    iconLabel: 'Callout icon',
    colors: {
      gray: 'Gray',
      blue: 'Blue',
      green: 'Green',
      yellow: 'Yellow',
      pink: 'Pink',
      purple: 'Purple'
    },
    picker: {
      searchLabel: 'Search emoji',
      searchPlaceholder: 'Search emoji',
      noResults: 'No emoji match your search.',
      recentsHeading: 'Recently used',
      categoryNames: {
        activities: 'Activities',
        'animals-nature': 'Animals & Nature',
        flags: 'Flags',
        'food-drink': 'Food & Drink',
        objects: 'Objects',
        'people-body': 'People & Body',
        'smileys-emotion': 'Smileys & Emotion',
        symbols: 'Symbols',
        'travel-places': 'Travel & Places'
      }
    }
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
