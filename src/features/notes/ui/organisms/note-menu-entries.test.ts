import { describe, expect, it, vi } from 'vitest';
import type { NoteSummaryDto } from '../../api/note.contracts';
import type { SectionGroup } from '../../model/note-sections';
import { noteMessages } from '../../messages';
import type {
  MenuEntry,
  MenuItemEntry,
  MenuLeafEntry,
  MenuSubmenuEntry
} from '@/shared/ui/molecules/menu-popover';
import {
  buildGroupMenuEntries,
  buildNoteMenuEntries
} from './note-menu-entries';
import type { GroupMenuActions, NoteMenuActions } from './note-menu-entries';

const messages = noteMessages.sidebar;

const groups: ReadonlyArray<SectionGroup> = [
  { id: 'work', name: 'Work', position: 0 },
  { id: 'home', name: 'Home', position: 1 }
];

function note(options: Partial<NoteSummaryDto> = {}): NoteSummaryDto {
  return {
    id: 'n1',
    title: 'Plan',
    groupId: 'work',
    version: 3,
    createdAt: 0,
    updatedAt: 0,
    parentId: null,
    databaseId: null,
    position: 0,
    pinnedAt: null,
    icon: null,
    iconColor: null,
    ...options
  };
}

function noteActions(): NoteMenuActions {
  return {
    onPinNote: vi.fn(),
    onUnpinNote: vi.fn(),
    onCreateSubpage: vi.fn(),
    onMoveNote: vi.fn(),
    onMoveNoteToTopLevel: vi.fn(),
    onExportNote: vi.fn(),
    onExportNotePdf: vi.fn(),
    onDeleteNote: vi.fn()
  };
}

function groupActions(): GroupMenuActions {
  return {
    onCreateNote: vi.fn(),
    onRenameGroup: vi.fn(),
    onExportGroup: vi.fn(),
    onExportGroupPdf: vi.fn(),
    onDeleteGroup: vi.fn()
  };
}

function findEntry(
  entries: ReadonlyArray<MenuEntry | MenuLeafEntry>,
  id: string
): MenuEntry {
  const entry = entries.find(candidate => candidate.id === id);
  if (!entry) {
    throw new Error(`No menu entry "${id}"`);
  }
  return entry;
}

function submenu(entries: ReadonlyArray<MenuEntry>, id: string) {
  const entry = findEntry(entries, id);
  if (entry.kind !== 'submenu') {
    throw new Error(`"${id}" is not a submenu`);
  }
  return entry;
}

function item(entries: ReadonlyArray<MenuEntry | MenuLeafEntry>, id: string) {
  const entry = findEntry(entries, id);
  if (entry.kind !== 'item') {
    throw new Error(`"${id}" is not an item`);
  }
  return entry;
}

/** Every label in the menu, submenus included. */
function allLabels(entries: ReadonlyArray<MenuEntry>): string[] {
  return entries.flatMap(entry => {
    if (entry.kind === 'submenu') {
      return [entry.label, ...allLabels(entry.entries)];
    }
    return entry.kind === 'item' || entry.kind === 'heading'
      ? [entry.label]
      : [];
  });
}

function expectExportSubmenu(
  exportEntry: MenuSubmenuEntry,
  onMarkdown: unknown,
  onPdf: unknown,
  targetId: string
) {
  expect(exportEntry.label).toBe(messages.exportMenu);
  expect(exportEntry.icon).toBe('download');
  expect(exportEntry.entries.map(entry => entry.id)).toEqual([
    'export-markdown',
    'export-pdf'
  ]);
  const markdown = item(exportEntry.entries, 'export-markdown');
  const pdf = item(exportEntry.entries, 'export-pdf');
  expect(markdown.label).toBe(noteMessages.exportFormats.markdown);
  expect(pdf.label).toBe(noteMessages.exportFormats.pdf);
  expect(markdown.icon).toBeDefined();
  expect(pdf.icon).toBeDefined();
  markdown.onSelect();
  expect(onMarkdown).toHaveBeenCalledWith(targetId);
  expect(onPdf).not.toHaveBeenCalled();
  pdf.onSelect();
  expect(onPdf).toHaveBeenCalledWith(targetId);
}

describe('buildNoteMenuEntries', () => {
  it('lists pin, subpage, "Move to", export and delete, without Move up/down', () => {
    const entries = buildNoteMenuEntries(note(), groups, noteActions());
    expect(entries.map(entry => entry.id)).toEqual([
      'pin',
      'add-subpage',
      'move-to',
      'separator',
      'export',
      'delete'
    ]);
    const labels = allLabels(entries);
    expect(labels).not.toContain('Move up');
    expect(labels).not.toContain('Move down');
  });

  it('gives every row of the main panel an icon', () => {
    const entries = buildNoteMenuEntries(
      note({ parentId: 'parent' }),
      groups,
      noteActions()
    );
    for (const entry of entries) {
      if (entry.kind === 'item' || entry.kind === 'submenu') {
        expect(entry.icon, entry.id).toBeDefined();
      }
    }
  });

  it('opens the groups and Ungrouped from "Move to", the current one checked', () => {
    const actions = noteActions();
    const entries = buildNoteMenuEntries(note(), groups, actions);
    const moveTo = submenu(entries, 'move-to');
    expect(moveTo.label).toBe(messages.moveTo);
    expect(moveTo.icon).toBe('folderMove');
    const targets = moveTo.entries.filter(
      (entry): entry is MenuItemEntry => entry.kind === 'item'
    );
    expect(targets.map(target => target.label)).toEqual([
      'Work',
      'Home',
      messages.ungrouped
    ]);
    expect(
      targets.map(target => [target.isChecked, target.isDisabled === true])
    ).toEqual([
      [true, true],
      [false, false],
      [false, false]
    ]);
    item(moveTo.entries, 'move-home').onSelect();
    expect(actions.onMoveNote).toHaveBeenCalledWith('n1', 'home');
    item(moveTo.entries, 'move-ungrouped').onSelect();
    expect(actions.onMoveNote).toHaveBeenCalledWith('n1', null);
  });

  it('checks Ungrouped for a note without a group', () => {
    const entries = buildNoteMenuEntries(
      note({ groupId: null }),
      groups,
      noteActions()
    );
    const ungrouped = item(
      submenu(entries, 'move-to').entries,
      'move-ungrouped'
    );
    expect(ungrouped.isChecked).toBe(true);
    expect(ungrouped.isDisabled).toBe(true);
  });

  it('exports the note from the "Export" submenu', () => {
    const actions = noteActions();
    const entries = buildNoteMenuEntries(note(), groups, actions);
    expectExportSubmenu(
      submenu(entries, 'export'),
      actions.onExportNote,
      actions.onExportNotePdf,
      'n1'
    );
  });

  it('offers "Move to top level" for a child page only', () => {
    const actions = noteActions();
    const child = buildNoteMenuEntries(
      note({ parentId: 'parent' }),
      groups,
      actions
    );
    expect(child.map(entry => entry.id)).toContain('move-top-level');
    item(child, 'move-top-level').onSelect();
    expect(actions.onMoveNoteToTopLevel).toHaveBeenCalledWith('n1', 3);
    const root = buildNoteMenuEntries(note(), groups, actions);
    expect(root.map(entry => entry.id)).not.toContain('move-top-level');
  });

  it('switches Pin to Unpin for a pinned note', () => {
    const actions = noteActions();
    const entries = buildNoteMenuEntries(
      note({ pinnedAt: 10 }),
      groups,
      actions
    );
    const unpin = item(entries, 'unpin');
    expect(unpin.label).toBe(messages.unpinNote);
    unpin.onSelect();
    expect(actions.onUnpinNote).toHaveBeenCalledWith('n1');
  });

  it('keeps the short menu of a pinned database row', () => {
    const entries = buildNoteMenuEntries(
      note({ databaseId: 'db', pinnedAt: 10 }),
      groups,
      noteActions()
    );
    expect(entries.map(entry => entry.id)).toEqual([
      'unpin',
      'separator',
      'export',
      'delete'
    ]);
    expect(submenu(entries, 'export').entries).toHaveLength(2);
  });
});

describe('buildGroupMenuEntries', () => {
  it('lists new note, rename, an "Export" submenu and delete, with icons', () => {
    const entries = buildGroupMenuEntries(groups[0], groupActions());
    expect(entries.map(entry => entry.id)).toEqual([
      'new-note',
      'rename',
      'export',
      'separator',
      'delete'
    ]);
    for (const entry of entries) {
      if (entry.kind === 'item' || entry.kind === 'submenu') {
        expect(entry.icon, entry.id).toBeDefined();
      }
    }
  });

  it('exports the group from the "Export" submenu', () => {
    const actions = groupActions();
    const entries = buildGroupMenuEntries(groups[0], actions);
    expectExportSubmenu(
      submenu(entries, 'export'),
      actions.onExportGroup,
      actions.onExportGroupPdf,
      'work'
    );
  });
});
