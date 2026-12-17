import { isErrorCode } from '@/shared/ipc/contracts';
import type { ErrorCode } from '@/shared/ipc/contracts';

export const sharedMessages = {
  appName: 'Autumn',
  actions: {
    save: 'Save',
    cancel: 'Cancel',
    delete: 'Delete',
    rename: 'Rename',
    create: 'Create',
    close: 'Close',
    dismiss: 'Dismiss',
    moreActions: 'More actions'
  },
  chrome: {
    fullscreen: 'Toggle full screen',
    splitHorizontal: 'Split notes top and bottom',
    splitVertical: 'Split notes side by side',
    minimizeWindow: 'Minimize window',
    maximizeWindow: 'Maximize or restore window',
    closeWindow: 'Close window',
    hideSidebar: (shortcut: string) => `Hide sidebar (${shortcut})`,
    showSidebar: (shortcut: string) => `Show sidebar (${shortcut})`,
    resizeSidebar: 'Resize sidebar',
    openGraph: (shortcut: string) => `Graph view (${shortcut})`,
    goHome: (shortcut: string) => `Home (${shortcut})`,
    /** Accessible name of the always-visible icon rail. */
    railLabel: 'App navigation',
    zoom: {
      region: 'Zoom controls',
      zoomIn: (shortcut: string) => `Zoom in (${shortcut})`,
      zoomOut: (shortcut: string) => `Zoom out (${shortcut})`,
      resetZoom: (shortcut: string) => `Reset zoom (${shortcut})`,
      resetZoomWithLevel: (percent: number, shortcut: string) =>
        `Zoom ${percent}%. Reset to 100% (${shortcut})`,
      level: (percent: number) => `${percent}%`
    }
  },
  shortcuts: {
    title: 'Keyboard shortcuts',
    alternativeSeparator: 'or',
    groups: {
      app: 'App',
      formatting: 'Formatting (in a note)'
    },
    actions: {
      newNote: 'New note (in the open note’s group)',
      toggleEditorMode: 'Switch raw / live editing',
      findInNote: 'Find in note',
      focusSearch: 'Search notes',
      toggleSidebar: 'Show or hide the sidebar',
      toggleGraph: 'Graph view',
      goHome: 'Go to Home',
      commandPalette: 'Command palette',
      openSettings: 'Settings',
      reloadNotes: 'Reload notes',
      closeTab: 'Close tab',
      switchTab: 'Switch to tab 1–8 (9: last tab)',
      nextTab: 'Next tab',
      previousTab: 'Previous tab',
      reopenClosedTab: 'Reopen closed tab',
      focusLeftPane: 'Focus the left split pane',
      focusRightPane: 'Focus the right split pane',
      moveTabLeft: 'Open tab in a split on the left / move it left',
      moveTabRight: 'Open tab in a split on the right / move it right',
      toggleLeaves: 'Falling leaves on / off',
      zoomIn: 'Zoom in',
      zoomOut: 'Zoom out',
      resetZoom: 'Reset zoom to 100%'
    }
  },
  errors: {
    validation_failed: 'The request contains invalid data.',
    not_found: 'The requested item no longer exists.',
    conflict: 'This item was changed elsewhere.',
    permission_denied: 'This operation is not permitted.',
    storage_error: 'The change could not be saved. Please try again.',
    internal_error: 'An unexpected internal error occurred.'
  } satisfies Record<ErrorCode, string>
} as const;

export function getSharedMessages() {
  return sharedMessages;
}

export function getSharedErrorMessage(code: string): string {
  return isErrorCode(code)
    ? sharedMessages.errors[code]
    : sharedMessages.errors.internal_error;
}
