import type { NoteSummaryDto } from '../../api/note.contracts';
import type { SectionGroup } from '../../model/note-sections';
import { noteMessages } from '../../messages';
import type {
  MenuEntry,
  MenuLeafEntry
} from '@/shared/ui/molecules/menu-popover';

const messages = noteMessages.sidebar;

/** What the `⋯` menu of a sidebar note can do (the sidebar's own callbacks). */
export interface NoteMenuActions {
  onPinNote: (noteId: string) => void;
  onUnpinNote: (noteId: string) => void;
  onCreateSubpage: (parentId: string) => void;
  onMoveNote: (noteId: string, groupId: string | null) => void;
  onMoveNoteToTopLevel: (noteId: string, expectedVersion: number) => void;
  onExportNote: (noteId: string) => void;
  onExportNotePdf: (noteId: string) => void;
  onDeleteNote: (noteId: string) => void;
}

/** What the `⋯` menu of a sidebar group can do. */
export interface GroupMenuActions {
  onCreateNote: (groupId: string | null) => void;
  onRenameGroup: (groupId: string) => void;
  onExportGroup: (groupId: string) => void;
  onExportGroupPdf: (groupId: string) => void;
  onDeleteGroup: (groupId: string) => void;
}

/** "Export" row whose submenu lists the formats. */
function exportSubmenu(
  onExportMarkdown: () => void,
  onExportPdf: () => void
): MenuEntry {
  return {
    kind: 'submenu',
    id: 'export',
    label: messages.exportMenu,
    icon: 'download',
    entries: [
      {
        kind: 'item',
        id: 'export-markdown',
        label: noteMessages.exportFormats.markdown,
        icon: 'code',
        onSelect: onExportMarkdown
      },
      {
        kind: 'item',
        id: 'export-pdf',
        label: noteMessages.exportFormats.pdf,
        icon: 'fileDownload',
        onSelect: onExportPdf
      }
    ]
  };
}

/** "Move to" row: the groups (current one checked) and Ungrouped. */
function moveToSubmenu(
  note: NoteSummaryDto,
  groups: ReadonlyArray<SectionGroup>,
  onMoveNote: NoteMenuActions['onMoveNote']
): MenuEntry {
  const currentGroupId = note.groupId ?? null;
  const targets: MenuLeafEntry[] = [
    ...groups.map<MenuLeafEntry>(group => ({
      kind: 'item',
      id: `move-${group.id}`,
      label: group.name,
      isChecked: currentGroupId === group.id,
      isDisabled: currentGroupId === group.id,
      onSelect: () => onMoveNote(note.id, group.id)
    })),
    {
      kind: 'item',
      id: 'move-ungrouped',
      label: messages.ungrouped,
      isChecked: currentGroupId === null,
      isDisabled: currentGroupId === null,
      onSelect: () => onMoveNote(note.id, null)
    }
  ];
  return {
    kind: 'submenu',
    id: 'move-to',
    label: messages.moveTo,
    icon: 'folderMove',
    entries: targets
  };
}

/**
 * Entries of a note's `⋯` menu (tree, Pinned, Recent and search results).
 * `groups` are listed in display order in the "Move to" submenu.
 */
export function buildNoteMenuEntries(
  note: NoteSummaryDto,
  groups: ReadonlyArray<SectionGroup>,
  actions: NoteMenuActions
): MenuEntry[] {
  const pinEntry: MenuEntry =
    note.pinnedAt === null
      ? {
          kind: 'item',
          id: 'pin',
          label: messages.pinNote,
          icon: 'pin',
          onSelect: () => actions.onPinNote(note.id)
        }
      : {
          kind: 'item',
          id: 'unpin',
          label: messages.unpinNote,
          icon: 'pin',
          onSelect: () => actions.onUnpinNote(note.id)
        };
  const fileEntries: MenuEntry[] = [
    exportSubmenu(
      () => actions.onExportNote(note.id),
      () => actions.onExportNotePdf(note.id)
    ),
    {
      kind: 'item',
      id: 'delete',
      label: messages.deleteNote,
      icon: 'trash',
      isDanger: true,
      onSelect: () => actions.onDeleteNote(note.id)
    }
  ];
  // A database row (listed only when pinned) moves with its database, not
  // through the tree's group and parent actions.
  if (note.databaseId !== null) {
    return [pinEntry, { kind: 'separator', id: 'separator' }, ...fileEntries];
  }
  const topLevelEntries: MenuEntry[] =
    note.parentId === null
      ? []
      : [
          {
            kind: 'item',
            id: 'move-top-level',
            label: messages.moveToTopLevel,
            icon: 'arrowUp',
            onSelect: () => actions.onMoveNoteToTopLevel(note.id, note.version)
          }
        ];
  return [
    pinEntry,
    {
      kind: 'item',
      id: 'add-subpage',
      label: messages.addSubpage,
      icon: 'plus',
      onSelect: () => actions.onCreateSubpage(note.id)
    },
    moveToSubmenu(note, groups, actions.onMoveNote),
    ...topLevelEntries,
    { kind: 'separator', id: 'separator' },
    ...fileEntries
  ];
}

/** Entries of a group's `⋯` menu in the sidebar. */
export function buildGroupMenuEntries(
  group: SectionGroup,
  actions: GroupMenuActions
): MenuEntry[] {
  return [
    {
      kind: 'item',
      id: 'new-note',
      label: messages.newNoteInGroup,
      icon: 'plus',
      onSelect: () => actions.onCreateNote(group.id)
    },
    {
      kind: 'item',
      id: 'rename',
      label: messages.renameGroup,
      icon: 'pencil',
      onSelect: () => actions.onRenameGroup(group.id)
    },
    exportSubmenu(
      () => actions.onExportGroup(group.id),
      () => actions.onExportGroupPdf(group.id)
    ),
    { kind: 'separator', id: 'separator' },
    {
      kind: 'item',
      id: 'delete',
      label: messages.deleteGroup,
      icon: 'trash',
      isDanger: true,
      onSelect: () => actions.onDeleteGroup(group.id)
    }
  ];
}
