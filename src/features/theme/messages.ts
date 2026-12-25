export const themeMessages = {
  label: 'Appearance',
  light: 'Light',
  dark: 'Dark',
  system: 'System',
  /** Tooltip and accessible name of the one-button theme switch. */
  cycle: (current: string, next: string) =>
    `Theme: ${current}. Switch to ${next}`,
  settings: {
    open: (shortcut: string) => `Settings (${shortcut})`,
    title: 'Settings',
    done: 'Done',
    sectionsLabel: 'Settings sections',
    sections: {
      general: 'General',
      shortcuts: 'Shortcuts',
      stats: 'Stats',
      mcp: 'AI / MCP'
    },
    editorModeLabel: 'Editing mode',
    editorModeToggle: 'Raw & live',
    editorModeLiveOnly: 'Live only',
    editorModeToggleDescription:
      'Notes open in live preview. Use the toolbar switch or the shortcut to edit the raw Markdown source.',
    editorModeLiveOnlyDescription:
      'Notes are always edited with the live preview and the Raw/Live switch is hidden.',
    vimModeLabel: 'Vim mode',
    vimModeToggle: 'Enable Vim keyboard navigation and editing',
    vimModeDescription: 'Use Vim-style keyboard controls for notes and panes.',
    transparencyLabel: 'Transparency',
    transparencyToggle: 'Let the window backdrop through',
    transparencyDescription:
      'Panels, menus and dialogs become translucent. Desktop blur depends on your system. Turn transparency off for solid surfaces.',
    transparencyIntensityLabel: 'Transparency level',
    transparencyIntensities: {
      subtle: 'Subtle',
      balanced: 'Balanced',
      strong: 'Strong'
    },
    transparencyIntensityHint:
      'Subtle keeps text crisp; strong lets more of the wallpaper through.',
    zoomLabel: 'Zoom',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    zoomReset: 'Reset',
    zoomLevel: (percent: number) => `${percent}%`,
    zoomDescription:
      'Scale the app interface. Press Cmd/Ctrl with +, - or 0 at any time.',
    callDetectionLabel: 'Calls',
    callDetectionToggle: 'Detect calls and offer to record',
    callDetectionDescription:
      'When Teams, Zoom, Meet, FaceTime or another app starts using the microphone, Autumn asks whether to record the call. Nothing is recorded until you choose Record.',
    exportLabel: 'Export',
    exportAll: 'Export all notes…',
    exportAllPdf: 'Export all as PDF…',
    exportAllDescription:
      'Saves every note as a .md file (images in assets/) or as a PDF in a folder you choose, with one sub-folder per group.',
    updatesLabel: 'Updates'
  }
} as const;
