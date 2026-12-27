import { describe, expect, it } from 'vitest';
import {
  PALETTE_COMMAND_IDS,
  buildPaletteCommands,
  isPaletteCommandId,
  toPaletteNotes
} from './palette-commands';
import type { PaletteCommandState } from './palette-commands';

const base: PaletteCommandState = {
  isMac: true,
  isHome: true,
  isGraphOpen: false,
  isSidebarCollapsed: false,
  hasOpenNote: false,
  isOpenNotePinned: false,
  isOpenNoteFullWidth: false,
  canToggleEditorMode: false,
  editorMode: 'live',
  themeMode: 'system',
  newNoteGroupName: null,
  isSplitView: false,
  canToggleSplit: false,
  isLeavesOn: false,
  tabCount: 0,
  hasActiveTab: false,
  canReopenClosedTab: false,
  focusedPaneSide: null,
  hasSplits: false
};

const idsOf = (commands: ReadonlyArray<{ id: string }>) =>
  commands.map(command => command.id);

describe('buildPaletteCommands', () => {
  it('offers Home, Graph view and Settings with their shortcuts', () => {
    const { navigation } = buildPaletteCommands(base);
    expect(idsOf(navigation)).toEqual(['home', 'graph', 'settings']);
    expect(navigation.map(command => command.shortcut)).toEqual([
      '⌘D',
      '⌘G',
      '⌘,'
    ]);
    expect(navigation[0].hint).toBeDefined();
    const other = buildPaletteCommands({
      ...base,
      isMac: false,
      isHome: false
    });
    expect(other.navigation[0]).toMatchObject({
      shortcut: 'Ctrl+D',
      hint: undefined
    });
  });

  it('hides note-only actions on Home', () => {
    const { actions } = buildPaletteCommands(base);
    expect(idsOf(actions)).toEqual([
      'newNote',
      'newGroup',
      'toggleSidebar',
      'reloadNotes',
      'toggleLeaves',
      'zoomIn',
      'zoomOut',
      'resetZoom',
      'themeLight',
      'themeDark',
      'themeSystem',
      'checkForUpdates'
    ]);
    expect(actions[0].shortcut).toBe('⌘N');
  });

  it('adds the editor mode toggle and export when a note is open', () => {
    const { actions } = buildPaletteCommands({
      ...base,
      isHome: false,
      hasOpenNote: true,
      canToggleEditorMode: true
    });
    expect(idsOf(actions)).toContain(PALETTE_COMMAND_IDS.toggleEditorMode);
    expect(idsOf(actions)).toContain(PALETTE_COMMAND_IDS.exportNote);
    expect(idsOf(actions)).toContain(PALETTE_COMMAND_IDS.exportNotePdf);
    const liveOnly = buildPaletteCommands({
      ...base,
      hasOpenNote: true,
      canToggleEditorMode: false
    });
    expect(idsOf(liveOnly.actions)).not.toContain(
      PALETTE_COMMAND_IDS.toggleEditorMode
    );
  });

  it('offers Find in note with Cmd/Ctrl+F only while a note is shown', () => {
    const withNote = buildPaletteCommands({
      ...base,
      isHome: false,
      hasOpenNote: true
    });
    expect(
      withNote.actions.find(
        command => command.id === PALETTE_COMMAND_IDS.findInNote
      )
    ).toMatchObject({ label: 'Find in note', icon: 'search', shortcut: '⌘F' });
    expect(
      buildPaletteCommands({
        ...base,
        isMac: false,
        hasOpenNote: true
      }).actions.find(command => command.id === PALETTE_COMMAND_IDS.findInNote)
        ?.shortcut
    ).toBe('Ctrl+F');
    expect(idsOf(buildPaletteCommands(base).actions)).not.toContain(
      PALETTE_COMMAND_IDS.findInNote
    );
    const overGraph = buildPaletteCommands({
      ...base,
      hasOpenNote: true,
      isGraphOpen: true
    });
    expect(idsOf(overGraph.actions)).not.toContain(
      PALETTE_COMMAND_IDS.findInNote
    );
  });

  it('offers Pin note or Unpin note for the open note, never at Home', () => {
    const pinIds = [PALETTE_COMMAND_IDS.pinNote, PALETTE_COMMAND_IDS.unpinNote];
    const pinCommands = (state: PaletteCommandState) =>
      buildPaletteCommands(state).actions.filter(command =>
        (pinIds as string[]).includes(command.id)
      );
    expect(pinCommands(base)).toEqual([]);
    expect(pinCommands({ ...base, isOpenNotePinned: true })).toEqual([]);
    expect(
      pinCommands({ ...base, isHome: false, hasOpenNote: true })
    ).toMatchObject([{ id: 'pinNote', label: 'Pin note', icon: 'pin' }]);
    expect(
      pinCommands({
        ...base,
        isHome: false,
        hasOpenNote: true,
        isOpenNotePinned: true
      })
    ).toMatchObject([{ id: 'unpinNote', label: 'Unpin note', icon: 'pin' }]);
  });

  it('offers the page width the open note does not have, only while it shows', () => {
    const widthCommand = (state: PaletteCommandState) =>
      buildPaletteCommands(state).actions.find(
        command => command.id === PALETTE_COMMAND_IDS.toggleFullWidth
      );
    const withNote = { ...base, isHome: false, hasOpenNote: true };
    expect(widthCommand(withNote)).toMatchObject({
      label: 'Full width',
      icon: 'fitWidth'
    });
    expect(
      widthCommand({ ...withNote, isOpenNoteFullWidth: true })
    ).toMatchObject({ label: 'Normal width', icon: 'fitWidth' });
    expect(widthCommand(base)).toBeUndefined();
    expect(widthCommand({ ...withNote, isGraphOpen: true })).toBeUndefined();
  });

  it('gives Cmd+N to "New note in <group>" when the open note has a group', () => {
    const { actions } = buildPaletteCommands({
      ...base,
      hasOpenNote: true,
      newNoteGroupName: 'Work'
    });
    expect(actions[0]).toMatchObject({
      id: 'newNoteInGroup',
      label: 'New note in Work',
      shortcut: '⌘N'
    });
    expect(actions[1].id).toBe('newNote');
    expect(actions[1].shortcut).toBeUndefined();
  });

  it('labels toggles after their next state and marks the current theme', () => {
    const state = {
      ...base,
      isGraphOpen: true,
      isSidebarCollapsed: true,
      hasOpenNote: true,
      canToggleEditorMode: true,
      editorMode: 'raw',
      themeMode: 'dark'
    } as const;
    const { navigation, actions } = buildPaletteCommands(state);
    const byId = (id: string) =>
      [...navigation, ...actions].find(command => command.id === id);
    expect(byId('graph')?.label).toBe('Close graph view');
    expect(byId('toggleSidebar')?.label).toBe('Show sidebar');
    expect(byId('toggleEditorMode')?.label).toBe('Switch to live preview');
    expect(byId('themeDark')?.hint).toBeDefined();
    expect(byId('themeLight')?.hint).toBeUndefined();
  });

  it('uses unique ids that the shell recognises', () => {
    const { navigation, actions } = buildPaletteCommands({
      ...base,
      hasOpenNote: true,
      canToggleEditorMode: true,
      newNoteGroupName: 'Work'
    });
    const ids = idsOf([...navigation, ...actions]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every(isPaletteCommandId)).toBe(true);
    expect(isPaletteCommandId('execute')).toBe(false);
  });
});

describe('tab, split and reload commands', () => {
  it('offers reload with Cmd+R and the split toggle only when it applies', () => {
    const { actions } = buildPaletteCommands(base);
    const byId = (id: string) => actions.find(command => command.id === id);
    expect(byId(PALETTE_COMMAND_IDS.reloadNotes)?.shortcut).toBe('⌘R');
    expect(byId(PALETTE_COMMAND_IDS.toggleSplit)).toBeUndefined();
    expect(byId('newTab')).toBeUndefined();
    const canSplit = buildPaletteCommands({ ...base, canToggleSplit: true });
    expect(
      canSplit.actions.find(
        command => command.id === PALETTE_COMMAND_IDS.toggleSplit
      )?.label
    ).toBe('Split view');
    const split = buildPaletteCommands({
      ...base,
      isSplitView: true,
      canToggleSplit: true
    });
    expect(
      split.actions.find(
        command => command.id === PALETTE_COMMAND_IDS.toggleSplit
      )?.label
    ).toBe('Close split view');
  });
});

describe('falling leaves command', () => {
  it('turns the leaves on or off with Ctrl+L on every platform', () => {
    const find = (state: PaletteCommandState) =>
      buildPaletteCommands(state).actions.find(
        command => command.id === PALETTE_COMMAND_IDS.toggleLeaves
      );
    expect(find(base)).toMatchObject({
      label: 'Falling leaves: turn on',
      shortcut: 'Ctrl+L',
      icon: 'leaf'
    });
    expect(find({ ...base, isLeavesOn: true, isMac: false })).toMatchObject({
      label: 'Falling leaves: turn off',
      shortcut: 'Ctrl+L'
    });
  });
});

describe('toPaletteNotes', () => {
  it('resolves group names and formats the update time', () => {
    const notes = toPaletteNotes(
      [
        {
          id: 'a',
          title: 'Plan',
          groupId: 'g1',
          version: 1,
          createdAt: 1,
          updatedAt: 5,
          parentId: null,
          databaseId: null,
          position: 0,
          pinnedAt: null,
          icon: 'rocket-launch',
          iconColor: 'purple'
        },
        {
          id: 'b',
          title: 'Loose',
          groupId: 'gone',
          version: 1,
          createdAt: 1,
          updatedAt: 7,
          parentId: null,
          databaseId: null,
          position: 0,
          pinnedAt: null,
          icon: null,
          iconColor: null
        }
      ],
      [{ id: 'g1', name: 'Work' }],
      updatedAt => `at ${updatedAt}`
    );
    expect(notes).toEqual([
      {
        id: 'a',
        title: 'Plan',
        icon: 'rocket-launch',
        iconColor: 'purple',
        groupName: 'Work',
        updatedAt: 5,
        updatedLabel: 'at 5'
      },
      {
        id: 'b',
        title: 'Loose',
        icon: null,
        iconColor: null,
        groupName: null,
        updatedAt: 7,
        updatedLabel: 'at 7'
      }
    ]);
  });
});

describe('tab and pane keyboard commands', () => {
  it('offers tab cycling, close and reopen with their shortcuts', () => {
    const { actions } = buildPaletteCommands({
      ...base,
      isHome: false,
      hasOpenNote: true,
      tabCount: 3,
      hasActiveTab: true,
      canReopenClosedTab: true
    });
    const byId = (id: string) => actions.find(command => command.id === id);
    expect(byId(PALETTE_COMMAND_IDS.nextTab)?.shortcut).toBe('⇧⌘]');
    expect(byId(PALETTE_COMMAND_IDS.previousTab)?.shortcut).toBe('⇧⌘[');
    expect(byId(PALETTE_COMMAND_IDS.closeTab)?.shortcut).toBe('⌘W');
    expect(byId(PALETTE_COMMAND_IDS.reopenClosedTab)?.shortcut).toBe('⇧⌘T');
    const single = idsOf(
      buildPaletteCommands({ ...base, tabCount: 1, hasActiveTab: true }).actions
    );
    expect(single).not.toContain(PALETTE_COMMAND_IDS.nextTab);
    expect(single).not.toContain(PALETTE_COMMAND_IDS.reopenClosedTab);
    expect(single).toContain(PALETTE_COMMAND_IDS.closeTab);
  });

  it('opens the tab in a split on either side when two notes are open', () => {
    const { actions } = buildPaletteCommands({
      ...base,
      tabCount: 2,
      hasActiveTab: true,
      canToggleSplit: true
    });
    const split = actions.find(
      command => command.id === PALETTE_COMMAND_IDS.moveTabRight
    );
    expect(split?.shortcut).toBe('⌥⇧⌘→');
    expect(idsOf(actions)).toContain(PALETTE_COMMAND_IDS.moveTabLeft);
    expect(idsOf(actions)).not.toContain(PALETTE_COMMAND_IDS.focusLeftPane);
  });

  it('focuses or moves into the other pane of a visible split, and merges', () => {
    const ids = idsOf(
      buildPaletteCommands({
        ...base,
        tabCount: 2,
        hasActiveTab: true,
        isSplitView: true,
        canToggleSplit: true,
        focusedPaneSide: 'start',
        hasSplits: true
      }).actions
    );
    expect(ids).toContain(PALETTE_COMMAND_IDS.focusRightPane);
    expect(ids).toContain(PALETTE_COMMAND_IDS.moveTabRight);
    expect(ids).not.toContain(PALETTE_COMMAND_IDS.focusLeftPane);
    expect(ids).not.toContain(PALETTE_COMMAND_IDS.moveTabLeft);
    expect(ids).toContain(PALETTE_COMMAND_IDS.mergePanes);
  });

  it('offers zoom in, zoom out, and reset zoom with current zoom hint', () => {
    const { actions } = buildPaletteCommands({
      ...base,
      isMac: false,
      zoomPercent: 125
    });
    const byId = (id: string) => actions.find(command => command.id === id);

    expect(byId(PALETTE_COMMAND_IDS.zoomIn)?.shortcut).toBe('Ctrl++');
    expect(byId(PALETTE_COMMAND_IDS.zoomOut)?.shortcut).toBe('Ctrl+-');
    expect(byId(PALETTE_COMMAND_IDS.resetZoom)?.shortcut).toBe('Ctrl+0');
    expect(byId(PALETTE_COMMAND_IDS.resetZoom)?.hint).toBe('125%');

    const atDefault = buildPaletteCommands({
      ...base,
      isMac: false,
      zoomPercent: 100
    }).actions.find(command => command.id === PALETTE_COMMAND_IDS.resetZoom);
    expect(atDefault?.hint).toBeUndefined();
  });
});
