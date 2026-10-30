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
  canToggleEditorMode: false,
  editorMode: 'live',
  themeMode: 'system',
  newNoteGroupName: null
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
      'themeLight',
      'themeDark',
      'themeSystem'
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
    const liveOnly = buildPaletteCommands({
      ...base,
      hasOpenNote: true,
      canToggleEditorMode: false
    });
    expect(idsOf(liveOnly.actions)).not.toContain(
      PALETTE_COMMAND_IDS.toggleEditorMode
    );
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
          updatedAt: 5
        },
        {
          id: 'b',
          title: 'Loose',
          groupId: 'gone',
          version: 1,
          createdAt: 1,
          updatedAt: 7
        }
      ],
      [{ id: 'g1', name: 'Work' }],
      updatedAt => `at ${updatedAt}`
    );
    expect(notes).toEqual([
      {
        id: 'a',
        title: 'Plan',
        groupName: 'Work',
        updatedAt: 5,
        updatedLabel: 'at 5'
      },
      {
        id: 'b',
        title: 'Loose',
        groupName: null,
        updatedAt: 7,
        updatedLabel: 'at 7'
      }
    ]);
  });
});
