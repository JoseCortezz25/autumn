export const themeMessages = {
  label: 'Appearance',
  light: 'Light',
  dark: 'Dark',
  system: 'System',
  settings: {
    open: (shortcut: string) => `Settings (${shortcut})`,
    title: 'Settings',
    done: 'Done',
    editorModeLabel: 'Editing mode',
    editorModeToggle: 'Edit & view',
    editorModeViewOnly: 'View only',
    editorModeToggleDescription:
      'Notes open in View mode. Use the pencil button or the shortcut to switch to editing.',
    editorModeViewOnlyDescription:
      'Notes are always shown read-only and the Edit/View switch is hidden. A new note stays editable until you open another note.'
  }
} as const;
